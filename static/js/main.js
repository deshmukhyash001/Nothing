import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';

const { jsPDF } = window.jspdf || {};

let currentItineraryPayload = null;

function initScene() {
  const canvas = document.getElementById('bg-canvas');
  if (!canvas) return;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.1,
    1000,
  );
  camera.position.set(0, 18, 34);

  const colorTop = new THREE.Color('#0f172a');
  const colorBottom = new THREE.Color('#020617');
  const hemi = new THREE.HemisphereLight(colorTop, colorBottom, 0.7);
  scene.add(hemi);

  const cyan = new THREE.Color('#22d3ee');
  const magenta = new THREE.Color('#e879f9');

  const gridMaterial = new THREE.LineBasicMaterial({
    color: cyan,
    transparent: true,
    opacity: 0.32,
  });

  const planeSize = 80;
  const divisions = 40;
  const gridHelper = new THREE.GridHelper(planeSize, divisions, cyan, cyan);
  gridHelper.material = gridMaterial;
  gridHelper.position.y = -5;
  scene.add(gridHelper);

  const geometry = new THREE.SphereGeometry(0.04, 6, 6);
  const particleCount = 400;
  const group = new THREE.Group();

  for (let i = 0; i < particleCount; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? cyan.clone() : magenta.clone(),
    });
    const p = new THREE.Mesh(geometry, mat);

    const radius = 4 + Math.random() * 26;
    const angle = Math.random() * Math.PI * 2;
    const height = -2 + Math.random() * 14;

    p.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
    p.userData = {
      baseRadius: radius,
      baseHeight: height,
      speed: 0.2 + Math.random() * 0.35,
    };

    group.add(p);
  }

  scene.add(group);

  const starGeom = new THREE.BufferGeometry();
  const starCount = 600;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount * 3; i += 3) {
    starPositions[i] = (Math.random() - 0.5) * 160;
    starPositions[i + 1] = 20 + Math.random() * 110;
    starPositions[i + 2] = (Math.random() - 0.5) * 160;
  }
  starGeom.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0x38bdf8,
    size: 0.7,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.85,
  });
  const stars = new THREE.Points(starGeom, starMat);
  scene.add(stars);

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  }

  window.addEventListener('resize', resize);
  resize();

  let t = 0;
  function animate() {
    requestAnimationFrame(animate);
    t += 0.0065;

    group.rotation.y += 0.0008;

    const radiusCam = 32;
    const camY = 18 + Math.sin(t * 0.3) * 2.5;
    const camX = Math.cos(t * 0.2) * radiusCam;
    const camZ = Math.sin(t * 0.2) * radiusCam;
    camera.position.set(camX, camY, camZ);
    camera.lookAt(0, 4, 0);

    group.children.forEach((p, idx) => {
      const u = p.userData;
      const localT = t * (1 + u.speed * 0.5) + idx * 0.03;
      const radius = u.baseRadius + Math.sin(localT * 2.2) * 0.4;
      const angle = localT * u.speed * 2.4 + idx * 0.1;
      const height = u.baseHeight + Math.sin(localT * 1.3) * 0.9;
      p.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
    });

    stars.rotation.y += 0.0004;
    renderer.render(scene, camera);
  }

  animate();
}

function showToast(message) {
  const toast = document.getElementById('toast');
  const msg = document.getElementById('toast-message');
  if (!toast || !msg) return;

  msg.textContent = message;
  toast.style.opacity = '1';

  clearTimeout(showToast._timeout);
  showToast._timeout = setTimeout(() => {
    toast.style.opacity = '0';
  }, 3200);
}

function setStatus(text, mode = 'idle') {
  const pill = document.getElementById('status-pill');
  if (!pill) return;

  pill.textContent = text;

  pill.style.borderColor = 'rgba(51,65,85,0.9)';
  pill.style.background =
    'radial-gradient(circle at top left, rgba(59,130,246,0.3), transparent 60%), rgba(15,23,42,0.96)';
  pill.style.color = 'rgb(148,163,184)';

  if (mode === 'loading') {
    pill.style.borderColor = 'rgba(56,189,248,0.9)';
    pill.style.color = 'rgb(125,211,252)';
  } else if (mode === 'success') {
    pill.style.borderColor = 'rgba(52,211,153,0.9)';
    pill.style.color = 'rgb(110,231,183)';
  } else if (mode === 'error') {
    pill.style.borderColor = 'rgba(248,113,113,0.9)';
    pill.style.color = 'rgb(252,165,165)';
  }
}

function renderItinerary(payload) {
  const { meta, itinerary } = payload || {};
  const emptyState = document.getElementById('empty-state');
  const tripSummaryCard = document.getElementById('trip-summary-card');
  const dayGrid = document.getElementById('day-cards-grid');
  const heading = document.getElementById('trip-heading');
  const metaEl = document.getElementById('trip-meta');
  const summaryEl = document.getElementById('trip-summary-text');
  const subtitle = document.getElementById('itinerary-subtitle');

  if (!meta || !itinerary || !dayGrid) {
    if (emptyState) emptyState.classList.remove('hidden');
    if (tripSummaryCard) tripSummaryCard.classList.add('hidden');
    if (subtitle) subtitle.textContent = 'Your day-by-day plan will appear here.';
    if (dayGrid) dayGrid.innerHTML = '';
    return;
  }

  if (emptyState) emptyState.classList.add('hidden');
  if (tripSummaryCard) tripSummaryCard.classList.remove('hidden');

  const tripTitle = meta.destination ? `Trip to ${meta.destination}` : 'Your custom itinerary';
  if (heading) heading.textContent = tripTitle;

  const dates = meta.start_date && meta.end_date ? `${meta.start_date} → ${meta.end_date}` : '';
  const budget = meta.budget ? ` · Budget: ${meta.budget}` : '';
  const interests = Array.isArray(meta.interests)
    ? meta.interests.join(', ')
    : meta.interests || '';
  const interestsStr = interests ? ` · Vibes: ${interests}` : '';

  if (metaEl) metaEl.textContent = `${dates}${budget}${interestsStr}`;
  if (summaryEl && itinerary.trip_summary) summaryEl.textContent = itinerary.trip_summary;

  if (subtitle) subtitle.textContent = 'Scroll through your AI-generated days below.';

  dayGrid.innerHTML = '';

  const days = Array.isArray(itinerary.days) ? itinerary.days : [];
  days.forEach((d) => {
    const card = document.createElement('article');
    card.className = 'day-card';

    const dayNum = d.day ?? '';
    const date = d.date ?? '';
    const title = d.title ?? '';

    const highlights = Array.isArray(d.highlights) ? d.highlights : [];
    const morning = d.morning ?? '';
    const afternoon = d.afternoon ?? '';
    const evening = d.evening ?? '';
    const notes = d.notes ?? '';

    card.innerHTML = `
      <div class="day-card-header">
        <div>
          <div class="day-badge">
            <i class="fa-solid fa-sun text-cyan-300"></i>
            <span>Day ${dayNum}</span>
          </div>
          <p class="day-date">${date}</p>
        </div>
        <div class="text-right text-[0.7rem] text-slate-400">
          <i class="fa-solid fa-location-dot text-cyan-300 mr-1"></i>
          ${meta.destination || ''}
        </div>
      </div>
      <h3 class="day-title">${title}</h3>
      <div class="day-section">
        <span>Morning</span>
        <p>${morning}</p>
      </div>
      <div class="day-section">
        <span>Afternoon</span>
        <p>${afternoon}</p>
      </div>
      <div class="day-section">
        <span>Evening</span>
        <p>${evening}</p>
      </div>
      ${
        highlights.length
          ? `<div class="day-highlights">${highlights
              .map((h) => `<span class="day-chip">${h}</span>`)
              .join('')}</div>`
          : ''
      }
      ${notes ? `<p class="mt-1 text-[0.68rem] text-slate-400">${notes}</p>` : ''}
    `;

    dayGrid.appendChild(card);
  });
}

async function fetchItinerary(formValues) {
  const generateBtn = document.getElementById('generate-btn');

  try {
    setStatus('Contacting NVIDIA Qwen…', 'loading');
    if (generateBtn) generateBtn.disabled = true;

    const response = await fetch('/api/plan-trip', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(formValues),
    });

    const data = await response.json();

    if (!response.ok) {
      const msg = data && data.error ? data.error : 'Failed to generate itinerary.';
      throw new Error(msg);
    }

    currentItineraryPayload = data;
    renderItinerary(data);
    setStatus('Itinerary ready · adjust and regenerate anytime', 'success');
    showToast('Itinerary generated successfully.');
  } catch (err) {
    console.error(err);
    const msg = err && err.message ? err.message : 'Unexpected error calling planner API.';
    setStatus(`Error · ${msg}`, 'error');
    showToast(msg);
  } finally {
    if (generateBtn) generateBtn.disabled = false;
  }
}

async function saveCurrentTrip() {
  if (!currentItineraryPayload) {
    showToast('Generate an itinerary first before saving.');
    return;
  }

  const { meta, itinerary } = currentItineraryPayload;

  const titlePrompt = `Title for this trip (optional):`;
  let title = window.prompt(
    titlePrompt,
    meta && meta.destination ? `Trip to ${meta.destination}` : 'AI Trip',
  );
  if (title === null) return;
  if (!title.trim()) title = meta && meta.destination ? `Trip to ${meta.destination}` : 'AI Trip';

  const userName = 'guest';

  try {
    const response = await fetch('/api/itineraries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        user_name: userName,
        title,
        meta,
        itinerary,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      const msg = data && data.error ? data.error : 'Failed to save itinerary.';
      throw new Error(msg);
    }

    showToast('Trip saved to your gallery.');
    setStatus('Trip saved · view it in My Trips', 'success');
    await loadTrips();
  } catch (err) {
    console.error(err);
    const msg = err && err.message ? err.message : 'Unexpected error saving trip.';
    showToast(msg);
    setStatus(`Error saving · ${msg}`, 'error');
  }
}

async function loadTrips() {
  const grid = document.getElementById('trips-grid');
  if (!grid) return;

  try {
    const response = await fetch('/api/itineraries');
    const data = await response.json();

    if (!response.ok) {
      throw new Error('Failed to load saved trips.');
    }

    grid.innerHTML = '';

    if (!Array.isArray(data) || data.length === 0) {
      grid.innerHTML =
        '<p class="col-span-full text-[0.72rem] text-slate-500">No saved trips yet. Generate an itinerary and hit Save Trip.</p>';
      return;
    }

    data.forEach((trip) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className =
        'group flex flex-col items-start gap-1 rounded-2xl border border-slate-800/90 bg-slate-950/70 px-3 py-3 text-left text-[0.72rem] text-slate-300 transition hover:border-cyan-400/80 hover:bg-slate-900/90 hover:shadow-[0_0_20px_rgba(56,189,248,0.45)]';

      const title = trip.title || 'Saved Trip';
      const destination = trip.destination || '';
      const dates =
        trip.start_date && trip.end_date ? `${trip.start_date} → ${trip.end_date}` : '';
      const created = trip.created_at ? new Date(trip.created_at).toLocaleDateString() : '';

      card.innerHTML = `
        <div class="flex w-full items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="inline-flex h-6 w-6 items-center justify-center rounded-xl bg-cyan-500/15 text-[0.65rem] text-cyan-300 ring-1 ring-cyan-400/70">
              <i class="fa-solid fa-plane-up"></i>
            </span>
            <div>
              <p class="text-[0.75rem] font-semibold text-slate-100 line-clamp-1">${title}</p>
              <p class="text-[0.7rem] text-slate-400 line-clamp-1">${destination}</p>
            </div>
          </div>
          <span class="text-[0.65rem] text-slate-500">${created}</span>
        </div>
        <p class="mt-1 text-[0.68rem] text-slate-500 line-clamp-1">${dates}</p>
      `;

      card.addEventListener('click', () => {
        showToast('This prototype list shows metadata only. Regenerate to view full details.');
      });

      grid.appendChild(card);
    });
  } catch (err) {
    console.error(err);
    grid.innerHTML =
      '<p class="col-span-full text-[0.72rem] text-rose-400">Error loading trips.</p>';
  }
}

function exportAsText() {
  if (!currentItineraryPayload) {
    showToast('Generate an itinerary first to export.');
    return;
  }

  const { meta, itinerary } = currentItineraryPayload;

  const lines = [];
  lines.push(`# Trip: ${meta.destination || 'Custom Trip'}`);
  if (meta.start_date && meta.end_date) {
    lines.push(`Dates: ${meta.start_date} → ${meta.end_date}`);
  }
  if (meta.budget) lines.push(`Budget: ${meta.budget}`);
  if (meta.interests) {
    const interests = Array.isArray(meta.interests)
      ? meta.interests.join(', ')
      : meta.interests;
    lines.push(`Interests: ${interests}`);
  }
  lines.push('');

  if (itinerary.trip_summary) {
    lines.push('Summary:');
    lines.push(itinerary.trip_summary);
    lines.push('');
  }

  const days = Array.isArray(itinerary.days) ? itinerary.days : [];
  days.forEach((d) => {
    lines.push(`Day ${d.day ?? ''} - ${d.date ?? ''}`);
    if (d.title) lines.push(d.title);
    if (d.morning) lines.push(`Morning: ${d.morning}`);
    if (d.afternoon) lines.push(`Afternoon: ${d.afternoon}`);
    if (d.evening) lines.push(`Evening: ${d.evening}`);
    const highlights = Array.isArray(d.highlights) ? d.highlights : [];
    if (highlights.length) lines.push(`Highlights: ${highlights.join(', ')}`);
    if (d.notes) lines.push(`Notes: ${d.notes}`);
    lines.push('');
  });

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const destination = meta.destination || 'trip';
  a.download = `${destination.replace(/\s+/g, '_').toLowerCase()}_itinerary.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  showToast('TXT file downloaded.');
}

function exportAsPdf() {
  if (!jsPDF) {
    showToast('PDF library not available in this environment.');
    return;
  }
  if (!currentItineraryPayload) {
    showToast('Generate an itinerary first to export.');
    return;
  }

  const { meta, itinerary } = currentItineraryPayload;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });

  const margin = 40;
  let y = margin;

  const destination = meta.destination || 'Custom Trip';
  doc.setFontSize(18);
  doc.text(`Trip: ${destination}`, margin, y);
  y += 22;

  doc.setFontSize(11);
  if (meta.start_date && meta.end_date) {
    doc.text(`Dates: ${meta.start_date} → ${meta.end_date}`, margin, y);
    y += 16;
  }
  if (meta.budget) {
    doc.text(`Budget: ${meta.budget}`, margin, y);
    y += 16;
  }
  if (meta.interests) {
    const interests = Array.isArray(meta.interests)
      ? meta.interests.join(', ')
      : meta.interests;
    doc.text(`Interests: ${interests}`, margin, y);
    y += 16;
  }

  y += 10;

  if (itinerary.trip_summary) {
    doc.setFontSize(12);
    doc.text('Summary:', margin, y);
    y += 16;

    doc.setFontSize(10);
    const summaryLines = doc.splitTextToSize(itinerary.trip_summary, 515);
    doc.text(summaryLines, margin, y);
    y += summaryLines.length * 13 + 10;
  }

  const days = Array.isArray(itinerary.days) ? itinerary.days : [];
  doc.setFontSize(11);

  days.forEach((d, idx) => {
    if (y > 750) {
      doc.addPage();
      y = margin;
    }

    const heading = `Day ${d.day ?? ''} - ${d.date ?? ''}`;
    doc.setFontSize(12);
    doc.text(heading, margin, y);
    y += 16;

    doc.setFontSize(10);

    const sections = [];
    if (d.title) sections.push({ label: '', text: d.title });
    if (d.morning) sections.push({ label: 'Morning', text: d.morning });
    if (d.afternoon) sections.push({ label: 'Afternoon', text: d.afternoon });
    if (d.evening) sections.push({ label: 'Evening', text: d.evening });
    const highlights = Array.isArray(d.highlights) ? d.highlights : [];
    if (highlights.length) sections.push({ label: 'Highlights', text: highlights.join(', ') });
    if (d.notes) sections.push({ label: 'Notes', text: d.notes });

    sections.forEach((s) => {
      if (y > 760) {
        doc.addPage();
        y = margin;
      }
      const label = s.label ? `${s.label}: ` : '';
      const lines = doc.splitTextToSize(`${label}${s.text}`, 515);
      doc.text(lines, margin, y);
      y += lines.length * 13 + 4;
    });

    if (idx < days.length - 1) {
      y += 6;
    }
  });

  const fileName = `${destination.replace(/\s+/g, '_').toLowerCase()}_itinerary.pdf`;
  doc.save(fileName);
  showToast('PDF downloaded.');
}

function setupForm() {
  const form = document.getElementById('trip-form');
  const prevStepBtn = document.getElementById('prev-step-btn');
  const nextStepBtn = document.getElementById('next-step-btn');
  const generateBtn = document.getElementById('generate-btn');
  const stepPillNumber = document.getElementById('step-pill-number');
  const stepPillLabel = document.getElementById('step-pill-label');
  const stepDots = document.getElementById('step-dots');
  const refreshBtn = document.getElementById('refresh-trips-btn');
  const saveBtn = document.getElementById('save-trip-btn');
  const exportTxtBtn = document.getElementById('export-text-btn');
  const exportPdfBtn = document.getElementById('export-pdf-btn');

  let currentStep = 1;
  const totalSteps = 3;

  const stepLabels = {
    1: 'Destination',
    2: 'Dates',
    3: 'Interests',
  };

  function updateStepUI() {
    for (let i = 1; i <= totalSteps; i++) {
      const section = document.getElementById(`step-${i}`);
      if (section) {
        if (i === currentStep) {
          section.classList.remove('hidden');
        } else {
          section.classList.add('hidden');
        }
      }
    }

    if (stepPillNumber) stepPillNumber.textContent = String(currentStep);
    if (stepPillLabel) stepPillLabel.textContent = stepLabels[currentStep] || '';

    if (stepDots && stepDots.children.length >= 3) {
      Array.from(stepDots.children).forEach((dot, idx) => {
        if (idx + 1 === currentStep) {
          dot.classList.remove('bg-slate-700', 'bg-slate-600');
          dot.classList.add('bg-cyan-400');
          dot.classList.toggle('w-4', true);
          dot.classList.toggle('w-1.5', false);
        } else if (idx + 1 < currentStep) {
          dot.classList.remove('bg-slate-700');
          dot.classList.add('bg-slate-500');
          dot.classList.toggle('w-1.5', true);
          dot.classList.toggle('w-4', false);
        } else {
          dot.classList.remove('bg-cyan-400', 'bg-slate-500');
          dot.classList.add('bg-slate-700');
          dot.classList.toggle('w-1.5', true);
          dot.classList.toggle('w-4', false);
        }
      });
    }

    if (prevStepBtn) {
      prevStepBtn.classList.toggle('hidden', currentStep === 1);
    }
    if (nextStepBtn && generateBtn) {
      if (currentStep === totalSteps) {
        nextStepBtn.classList.add('hidden');
        generateBtn.classList.remove('hidden');
      } else {
        nextStepBtn.classList.remove('hidden');
        generateBtn.classList.add('hidden');
      }
    }
  }

  function validateStep(step) {
    const formData = new FormData(form);
    if (step === 1) {
      const destination = formData.get('destination')?.toString().trim();
      if (!destination) {
        showToast('Please enter a destination before continuing.');
        return false;
      }
    }
    if (step === 2) {
      const start_date = formData.get('start_date')?.toString();
      const end_date = formData.get('end_date')?.toString();
      if (!start_date || !end_date) {
        showToast('Select both start and end dates to continue.');
        return false;
      }
    }
    return true;
  }

  if (nextStepBtn) {
    nextStepBtn.addEventListener('click', () => {
      if (!form) return;
      if (!validateStep(currentStep)) return;
      if (currentStep < totalSteps) {
        currentStep += 1;
        updateStepUI();
      }
    });
  }

  if (prevStepBtn) {
    prevStepBtn.addEventListener('click', () => {
      if (currentStep > 1) {
        currentStep -= 1;
        updateStepUI();
      }
    });
  }

  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();

      const formData = new FormData(form);
      const destination = formData.get('destination')?.toString().trim();
      const start_date = formData.get('start_date')?.toString();
      const end_date = formData.get('end_date')?.toString();
      const budget = formData.get('budget')?.toString().trim();
      const interestsRaw = formData.get('interests')?.toString().trim();

      if (!destination || !start_date || !end_date) {
        showToast('Destination and dates are required.');
        return;
      }

      const interests = interestsRaw
        ? interestsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

      const payload = {
        destination,
        start_date,
        end_date,
        budget: budget || undefined,
        interests,
      };

      fetchItinerary(payload);
    });

    // Initialize multi-step UI on load
    updateStepUI();
  }

  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      loadTrips();
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      saveCurrentTrip();
    });
  }

  if (exportTxtBtn) {
    exportTxtBtn.addEventListener('click', () => {
      exportAsText();
    });
  }

  if (exportPdfBtn) {
    exportPdfBtn.addEventListener('click', () => {
      exportAsPdf();
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  initScene();
  setupForm();
  loadTrips();
});

