import os
from datetime import datetime

from flask import Flask, jsonify, request, render_template
from flask_sqlalchemy import SQLAlchemy
from dotenv import load_dotenv
from openai import OpenAI, OpenAIError


base_dir = os.path.abspath(os.path.dirname(__file__))

load_dotenv()

db = SQLAlchemy()


def create_app():
    app = Flask(__name__)

    app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "dev-secret-key")
    app.config["SQLALCHEMY_DATABASE_URI"] = (
        os.environ.get("DATABASE_URL")
        or f"sqlite:///{os.path.join(base_dir, 'instance', 'travel_planner.db')}"
    )
    app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

    # Ensure instance folder exists for SQLite
    instance_path = os.path.join(base_dir, "instance")
    os.makedirs(instance_path, exist_ok=True)

    db.init_app(app)

    from models import User, Itinerary  # noqa: F401

    with app.app_context():
        db.create_all()

    register_routes(app)

    return app


def get_nvidia_client():
    api_key = os.environ.get("NVIDIA_API_KEY")
    if not api_key:
        raise RuntimeError("NVIDIA_API_KEY is not set in environment variables.")

    # Be tolerant if user pastes "Bearer <token>" into .env
    if api_key.lower().startswith("bearer "):
        api_key = api_key.split(" ", 1)[1].strip()

    # NVIDIA endpoints are OpenAI-compatible
    client = OpenAI(
        api_key=api_key,
        base_url=os.environ.get("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1"),
    )
    return client


def parse_json_from_model_content(content: str):
    import json

    if not content or not isinstance(content, str):
        raise ValueError("Empty model response content")

    # First attempt: strict JSON
    try:
        return json.loads(content)
    except json.JSONDecodeError:
        pass

    # Remove common code fences
    cleaned = content.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`").strip()
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:].strip()

    # Try to extract the outermost JSON object
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            return json.loads(cleaned[start : end + 1])
        except json.JSONDecodeError:
            pass

    raise ValueError("Failed to parse model response as JSON")


def register_routes(app: Flask):
    @app.route("/", methods=["GET"])
    def index():
        return render_template("index.html")

    @app.route("/api/health", methods=["GET"])
    def health_check():
        return jsonify({"status": "ok"}), 200

    @app.route("/api/plan-trip", methods=["POST"])
    def plan_trip():
        """
        Generate an AI-based itinerary using an NVIDIA-hosted model.
        Expects JSON with: destination, start_date, end_date, budget, interests.
        """
        data = request.get_json() or {}

        destination = data.get("destination")
        start_date = data.get("start_date")
        end_date = data.get("end_date")
        budget = data.get("budget")
        interests = data.get("interests", [])

        if not destination or not start_date or not end_date:
            return (
                jsonify({"error": "destination, start_date, and end_date are required"}),
                400,
            )

        try:
            start = datetime.fromisoformat(start_date)
            end = datetime.fromisoformat(end_date)
        except ValueError:
            return jsonify({"error": "Dates must be in ISO format YYYY-MM-DD"}), 400

        if end < start:
            return jsonify({"error": "end_date must be after start_date"}), 400

        days_count = (end - start).days + 1

        try:
            client = get_nvidia_client()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500

        # Build a structured system + user prompt for Qwen
        interests_str = ", ".join(interests) if isinstance(interests, list) else str(interests)

        system_prompt = (
            "You are an AI travel planner. Given a destination, date range, budget, "
            "and interests, you create a structured, day-by-day travel itinerary. "
            "Return strictly in JSON with the following schema: "
            "{ 'trip_summary': string, 'days': [ { 'day': number, 'date': 'YYYY-MM-DD', "
            "'title': string, 'highlights': [string], 'morning': string, "
            "'afternoon': string, 'evening': string, 'notes': string } ] }."
        )

        user_prompt = (
            f"Destination: {destination}\n"
            f"Start date: {start_date}\n"
            f"End date: {end_date}\n"
            f"Number of days: {days_count}\n"
            f"Budget: {budget}\n"
            f"Traveler interests: {interests_str}\n\n"
            "Generate a realistic but inspiring daily itinerary following the JSON schema.\n"
            "Return ONLY valid JSON. Do not wrap in markdown, do not include extra text."
        )

        model_name = os.environ.get("NVIDIA_MODEL", "tiiuae/falcon3-7b-instruct")
        timeout_seconds = int(os.environ.get("NVIDIA_TIMEOUT_SECONDS", "45"))

        try:
            response = client.chat.completions.create(
                model=model_name,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.6,
                top_p=0.95,
                max_tokens=2048,
                timeout=timeout_seconds,
            )
        except OpenAIError as e:
            return jsonify({"error": f"AI service error: {str(e)}"}), 502
        except Exception as e:
            return jsonify({"error": f"Unexpected AI error: {str(e)}"}), 500

        try:
            content = response.choices[0].message.content
        except (AttributeError, IndexError, KeyError):
            return jsonify({"error": "Invalid response from AI service"}), 502

        try:
            itinerary_data = parse_json_from_model_content(content)
        except ValueError:
            return jsonify({"error": "Failed to parse AI response as JSON"}), 502

        return jsonify(
            {
                "meta": {
                    "destination": destination,
                    "start_date": start_date,
                    "end_date": end_date,
                    "budget": budget,
                    "interests": interests,
                },
                "itinerary": itinerary_data,
            }
        ), 200

    @app.route("/api/itineraries", methods=["GET"])
    def list_itineraries():
        from models import Itinerary

        itineraries = Itinerary.query.order_by(Itinerary.created_at.desc()).all()
        return jsonify([i.to_dict() for i in itineraries]), 200

    @app.route("/api/itineraries", methods=["POST"])
    def save_itinerary():
        """
        Persist an itinerary. Expects JSON:
        {
          "user_name": "Optional simple user id",
          "title": "...",
          "meta": { ... },
          "itinerary": { ... }
        }
        """
        from models import User, Itinerary

        payload = request.get_json() or {}
        user_name = payload.get("user_name") or "guest"
        title = payload.get("title") or f"Trip to {payload.get('meta', {}).get('destination', '')}"

        import json

        meta = payload.get("meta") or {}
        itinerary_data = payload.get("itinerary") or {}

        if not title or not itinerary_data:
            return jsonify({"error": "title and itinerary are required"}), 400

        user = User.query.filter_by(name=user_name).first()
        if not user:
            user = User(name=user_name)
            db.session.add(user)
            db.session.flush()

        itinerary = Itinerary(
            user_id=user.id,
            title=title,
            destination=meta.get("destination"),
            start_date=meta.get("start_date"),
            end_date=meta.get("end_date"),
            budget=meta.get("budget"),
            interests=", ".join(meta.get("interests", []))
            if isinstance(meta.get("interests"), list)
            else str(meta.get("interests", "")),
            raw_json=json.dumps({"meta": meta, "itinerary": itinerary_data}),
        )

        db.session.add(itinerary)
        db.session.commit()

        return jsonify(itinerary.to_dict()), 201


if __name__ == "__main__":
    app = create_app()
    app.run(debug=True)

