// =====================
// IndexedDB Setup
// =====================
const DB_NAME = 'FieldSnapDB';
const DB_VERSION = 1;
const STORE_NAME = 'observations';

let db = null;

function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    
    request.onerror = () => reject(request.error);
    
    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };
    
    request.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
  });
}

// =====================
// Database Operations
// =====================
function generateId() {
  return 'OBS-' + Date.now().toString(36).toUpperCase();
}

function saveObservation(observation) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_NAME], 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.add(observation);
    request.onsuccess = () => resolve(observation);
    request.onerror = () => reject(request.error);
  });
}

function deleteObservation(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_NAME], 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function getAllObservations() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_NAME], 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.getAll();
    request.onsuccess = () => {
      const obs = request.result.sort((a, b) => 
        new Date(b.timestamp) - new Date(a.timestamp)
      );
      resolve(obs);
    };
    request.onerror = () => reject(request.error);
  });
}

function getObservation(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_NAME], 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// =====================
// GPS Functions
// =====================
function getGPSPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation not supported'));
      return;
    }
    
    const options = {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0
    };
    
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude
      }),
      (err) => reject(err),
      options
    );
  });
}

function updateGPSStatus(status, text) {
  const el = document.getElementById('gpsStatus');
  el.className = 'gps-status ' + status;
  el.querySelector('.gps-text').textContent = text;
}

// =====================
// UI Functions
// =====================
function showToast(message, type = 'default') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = 'toast show ' + type;
  setTimeout(() => toast.classList.remove('show'), 3000);
}

function showLoading(text) {
  document.getElementById('loadingText').textContent = text;
  document.getElementById('loadingOverlay').classList.add('active');
}

function hideLoading() {
  document.getElementById('loadingOverlay').classList.remove('active');
}

function formatTimestamp(isoString) {
  const d = new Date(isoString);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function formatCoords(lat, lon) {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(6)} ${latDir}, ${Math.abs(lon).toFixed(6)} ${lonDir}`;
}

// =====================
// Render Functions
// =====================
async function render() {
  const observations = await getAllObservations();
  const list = document.getElementById('observationList');
  const empty = document.getElementById('emptyState');
  const header = document.getElementById('sectionHeader');
  const count = document.getElementById('obsCount');
  const exportActions = document.getElementById('exportActions');
  
  if (observations.length === 0) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    header.classList.remove('visible');
    exportActions.classList.remove('visible');
  } else {
    empty.classList.add('hidden');
    header.classList.add('visible');
    exportActions.classList.add('visible');
    count.textContent = observations.length;
    
    list.innerHTML = observations.map(obs => {
      const photoURL = URL.createObjectURL(obs.photo);
      return `
        <div class="observation-card" data-id="${obs.id}">
          <img class="obs-thumbnail" src="${photoURL}" alt="Observation photo" data-action="preview">
          <div class="obs-content">
            <div class="obs-species">${escapeHtml(obs.species)}</div>
            <div class="obs-coords">${formatCoords(obs.latitude, obs.longitude)}</div>
            <div class="obs-timestamp">${formatTimestamp(obs.timestamp)}</div>
            <div class="obs-id">${obs.id}</div>
          </div>
          <div class="obs-actions">
            <button class="delete-btn" data-action="delete" title="Delete">&times;</button>
          </div>
        </div>
      `;
    }).join('');
  }
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// =====================
// Pending Observation (before species entry)
// =====================
let pendingObservation = null;

// =====================
// Photo Capture Flow
// =====================
async function handlePhotoCapture(file) {
  if (!file) return;
  
  showLoading('Getting GPS location...');
  updateGPSStatus('loading', 'Locating...');
  
  try {
    const position = await getGPSPosition();
    updateGPSStatus('', 'GPS Ready');
    hideLoading();
    
    // Store pending observation data
    pendingObservation = {
      photo: file,
      latitude: position.latitude,
      longitude: position.longitude,
      timestamp: new Date().toISOString()
    };
    
    // Show species input modal
    openSpeciesModal();
    
  } catch (err) {
    hideLoading();
    updateGPSStatus('error', 'GPS Error');
    
    if (err.code === 1) {
      showToast('Location permission denied', 'error');
    } else if (err.code === 2) {
      showToast('Location unavailable', 'error');
    } else if (err.code === 3) {
      showToast('Location request timed out', 'error');
    } else {
      showToast('Failed to get location', 'error');
    }
  }
}

// =====================
// Species Modal
// =====================
function openSpeciesModal() {
  document.getElementById('speciesInput').value = '';
  document.getElementById('speciesModal').classList.add('active');
  setTimeout(() => document.getElementById('speciesInput').focus(), 100);
}

function closeSpeciesModal() {
  document.getElementById('speciesModal').classList.remove('active');
  pendingObservation = null;
}

async function handleSpeciesSubmit(e) {
  e.preventDefault();
  
  const speciesInput = document.getElementById('speciesInput');
  const species = speciesInput.value.trim();
  
  if (!species) {
    showToast('Please enter a species', 'error');
    speciesInput.focus();
    return;
  }
  
  if (!pendingObservation) {
    showToast('No observation data', 'error');
    closeSpeciesModal();
    return;
  }
  
  try {
    const observation = {
      id: generateId(),
      species: species,
      latitude: pendingObservation.latitude,
      longitude: pendingObservation.longitude,
      timestamp: pendingObservation.timestamp,
      photo: pendingObservation.photo
    };
    
    await saveObservation(observation);
    closeSpeciesModal();
    showToast('Observation saved', 'success');
    render();
    
  } catch (err) {
    showToast('Failed to save observation', 'error');
    console.error(err);
  }
}

// =====================
// Export Functions
// =====================
async function exportCSV() {
  const observations = await getAllObservations();
  
  if (observations.length === 0) {
    showToast('No observations to export', 'error');
    return;
  }
  
  const header = 'id,species,latitude,longitude,timestamp,photo_filename';
  const rows = observations.map(obs => {
    const filename = `${obs.id}.jpg`;
    const species = `"${obs.species.replace(/"/g, '""')}"`;
    return `${obs.id},${species},${obs.latitude},${obs.longitude},${obs.timestamp},${filename}`;
  });
  
  const csv = [header, ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = `fieldsnap_export_${Date.now()}.csv`;
  a.click();
  
  URL.revokeObjectURL(url);
  showToast('CSV exported', 'success');
}

async function exportZIP() {
  if (typeof JSZip === 'undefined') {
    showToast('ZIP library not loaded', 'error');
    return;
  }
  
  const observations = await getAllObservations();
  
  if (observations.length === 0) {
    showToast('No photos to export', 'error');
    return;
  }
  
  showLoading('Creating ZIP file...');
  
  try {
    const zip = new JSZip();
    const photos = zip.folder('photos');
    
    for (const obs of observations) {
      const filename = `${obs.id}.jpg`;
      photos.file(filename, obs.photo);
    }
    
    // Add CSV to ZIP
    const header = 'id,species,latitude,longitude,timestamp,photo_filename';
    const rows = observations.map(obs => {
      const filename = `${obs.id}.jpg`;
      const species = `"${obs.species.replace(/"/g, '""')}"`;
      return `${obs.id},${species},${obs.latitude},${obs.longitude},${obs.timestamp},${filename}`;
    });
    const csv = [header, ...rows].join('\n');
    zip.file('observations.csv', csv);
    
    const content = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(content);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `fieldsnap_photos_${Date.now()}.zip`;
    a.click();
    
    URL.revokeObjectURL(url);
    hideLoading();
    showToast('ZIP exported', 'success');
    
  } catch (err) {
    hideLoading();
    showToast('Failed to create ZIP', 'error');
    console.error(err);
  }
}

// =====================
// Delete Handling
// =====================
let deleteTargetId = null;

function openDeleteModal(id) {
  deleteTargetId = id;
  document.getElementById('deleteModal').classList.add('active');
}

function closeDeleteModal() {
  document.getElementById('deleteModal').classList.remove('active');
  deleteTargetId = null;
}

async function confirmDelete() {
  if (deleteTargetId) {
    await deleteObservation(deleteTargetId);
    closeDeleteModal();
    showToast('Observation deleted');
    render();
  }
}

// =====================
// Preview Handling
// =====================
async function openPreview(id) {
  const obs = await getObservation(id);
  if (!obs) return;
  
  const modal = document.getElementById('previewModal');
  const img = document.getElementById('previewImage');
  const info = document.getElementById('previewInfo');
  
  img.src = URL.createObjectURL(obs.photo);
  info.innerHTML = `
    <div><strong>Species:</strong> ${escapeHtml(obs.species)}</div>
    <div><strong>ID:</strong> ${obs.id}</div>
    <div><strong>Coordinates:</strong> ${formatCoords(obs.latitude, obs.longitude)}</div>
    <div><strong>Time:</strong> ${formatTimestamp(obs.timestamp)}</div>
  `;
  
  modal.classList.add('active');
}

function closePreview() {
  document.getElementById('previewModal').classList.remove('active');
}

// =====================
// Event Listeners
// =====================
function setupEventListeners() {
  // Photo input
  document.getElementById('photoInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      handlePhotoCapture(file);
      e.target.value = '';
    }
  });
  
  // Species modal
  document.getElementById('speciesForm').addEventListener('submit', handleSpeciesSubmit);
  document.getElementById('cancelSpeciesBtn').addEventListener('click', closeSpeciesModal);
  document.getElementById('speciesModal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeSpeciesModal();
  });
  
  // Export buttons
  document.getElementById('exportCsvBtn').addEventListener('click', exportCSV);
  document.getElementById('exportZipBtn').addEventListener('click', exportZIP);
  
  // Delete modal
  document.getElementById('cancelDeleteBtn').addEventListener('click', closeDeleteModal);
  document.getElementById('confirmDeleteBtn').addEventListener('click', confirmDelete);
  document.getElementById('deleteModal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeDeleteModal();
  });
  
  // Preview modal
  document.getElementById('closePreviewBtn').addEventListener('click', closePreview);
  document.getElementById('previewModal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closePreview();
  });
  
  // Observation list actions
  document.getElementById('observationList').addEventListener('click', (e) => {
    const card = e.target.closest('.observation-card');
    if (!card) return;
    
    const id = card.dataset.id;
    const action = e.target.closest('[data-action]')?.dataset.action;
    
    if (action === 'delete') {
      openDeleteModal(id);
    } else if (action === 'preview') {
      openPreview(id);
    }
  });
  
  // Keyboard
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSpeciesModal();
      closeDeleteModal();
      closePreview();
    }
  });
}

// =====================
// Service Worker
// =====================
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('service-worker.js')
      .then(() => console.log('SW registered'))
      .catch((err) => console.log('SW registration failed:', err));
  }
}

// =====================
// Initialize
// =====================
async function init() {
  registerSW();
  await initDB();
  setupEventListeners();
  render();
  
  if (!navigator.geolocation) {
    updateGPSStatus('error', 'GPS Not Available');
  }
}

init();

