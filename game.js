'use strict';

// Game State
const state = {
    images: [],
    currentImage: null,
    currentImageIndex: -1,
    differences: [],
    foundCount: 0,
    isPlaying: false
};

// Constants
const NUM_DIFFERENCES = 10;
const MIN_DISTANCE_BETWEEN = 50;
const EDGE_MARGIN = 30;
const TOUCH_TOLERANCE = 30;
const MOUSE_TOLERANCE = 25;
const MAX_DISPLAY_SIZE = 800;

// DOM Elements
const fileInput = document.getElementById('file-input');
const fileCount = document.getElementById('file-count');
const uploadSection = document.getElementById('upload-section');
const gameSection = document.getElementById('game-section');
const originalCanvas = document.getElementById('original-canvas');
const modifiedCanvas = document.getElementById('modified-canvas');
const counter = document.getElementById('counter');
const resetBtn = document.getElementById('reset-btn');
const newGameBtn = document.getElementById('new-game-btn');
const completionMessage = document.getElementById('completion-message');

// Audio context for ding sound
let audioContext = null;

// Contexts
let originalCtx, modifiedCtx;

// Initialize
function init() {
    originalCtx = originalCanvas.getContext('2d', { willReadFrequently: true });
    modifiedCtx = modifiedCanvas.getContext('2d', { willReadFrequently: true });

    // Event listeners
    fileInput.addEventListener('change', handleFileSelect);
    resetBtn.addEventListener('click', resetGame);
    newGameBtn.addEventListener('click', newGame);

    // Click/touch on modified canvas only
    modifiedCanvas.addEventListener('click', handleInteraction);
    modifiedCanvas.addEventListener('touchend', handleTouchInteraction);

    // Prevent default touch behaviors
    modifiedCanvas.addEventListener('touchstart', preventZoom, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());

    // Enable audio on first interaction (iOS requirement)
    document.addEventListener('touchstart', enableAudio, { once: true });
    document.addEventListener('click', enableAudio, { once: true });
}

function enableAudio() {
    // Initialize Web Audio API on user interaction (required for iOS)
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioContext.state === 'suspended') {
        audioContext.resume();
    }
}

function preventZoom(e) {
    if (e.touches.length > 1) {
        e.preventDefault();
    }
}

// File handling
function handleFileSelect(e) {
    const files = Array.from(e.target.files);
    const imageFiles = files.filter(f => f.type === 'image/jpeg' || f.type === 'image/png');

    if (imageFiles.length === 0) {
        fileCount.textContent = 'No valid images selected';
        fileCount.classList.remove('ready');
        return;
    }

    state.images = [];
    let loaded = 0;

    imageFiles.forEach((file, index) => {
        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                state.images.push(img);
                loaded++;
                updateFileCount(loaded, imageFiles.length);

                if (loaded === imageFiles.length && state.images.length >= 1) {
                    startGame();
                }
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    });
}

function updateFileCount(loaded, total) {
    fileCount.textContent = `Loaded ${loaded} of ${total} images`;
    if (loaded === total) {
        fileCount.classList.add('ready');
    }
}

// Game control
function startGame() {
    uploadSection.classList.remove('active');
    gameSection.classList.add('active');
    newGame();
}

function newGame() {
    if (state.images.length === 0) return;

    // Select random image (different from current if possible)
    let newIndex;
    if (state.images.length === 1) {
        newIndex = 0;
    } else {
        do {
            newIndex = Math.floor(Math.random() * state.images.length);
        } while (newIndex === state.currentImageIndex);
    }

    state.currentImageIndex = newIndex;
    state.currentImage = state.images[newIndex];

    initializeGame();
}

function resetGame() {
    if (!state.currentImage) return;
    initializeGame();
}

function initializeGame() {
    state.differences = [];
    state.foundCount = 0;
    state.isPlaying = true;

    completionMessage.classList.add('hidden');
    newGameBtn.classList.remove('highlight');
    updateCounter();

    generateGame();
}

function generateGame() {
    const img = state.currentImage;

    // Calculate display size maintaining aspect ratio
    let displayWidth = img.width;
    let displayHeight = img.height;

    if (displayWidth > MAX_DISPLAY_SIZE || displayHeight > MAX_DISPLAY_SIZE) {
        const scale = MAX_DISPLAY_SIZE / Math.max(displayWidth, displayHeight);
        displayWidth = Math.floor(displayWidth * scale);
        displayHeight = Math.floor(displayHeight * scale);
    }

    // Set canvas sizes
    originalCanvas.width = displayWidth;
    originalCanvas.height = displayHeight;
    modifiedCanvas.width = displayWidth;
    modifiedCanvas.height = displayHeight;

    // Draw original image
    originalCtx.drawImage(img, 0, 0, displayWidth, displayHeight);

    // Draw to modified canvas
    modifiedCtx.drawImage(img, 0, 0, displayWidth, displayHeight);

    // Generate differences on modified canvas
    generateDifferences(displayWidth, displayHeight);
}

function generateDifferences(width, height) {
    const differences = [];
    const maxAttempts = 1000;
    let attempts = 0;

    while (differences.length < NUM_DIFFERENCES && attempts < maxAttempts) {
        attempts++;

        // Random position with edge margin (need extra margin for sampling)
        const margin = EDGE_MARGIN + 20;
        const x = margin + Math.random() * (width - 2 * margin);
        const y = margin + Math.random() * (height - 2 * margin);

        // Check minimum distance from existing differences
        let tooClose = false;
        for (const diff of differences) {
            const dist = Math.sqrt(Math.pow(x - diff.x, 2) + Math.pow(y - diff.y, 2));
            if (dist < MIN_DISTANCE_BETWEEN) {
                tooClose = true;
                break;
            }
        }

        if (tooClose) continue;

        // Random size for the removed detail
        const radius = 10 + Math.random() * 12;
        const diff = { x: Math.round(x), y: Math.round(y), radius, found: false };

        // Apply content-aware removal
        applyContentAwareRemoval(diff);
        differences.push(diff);
    }

    state.differences = differences;
}

// Content-aware removal: samples surrounding pixels and paints over the area
function applyContentAwareRemoval(diff) {
    const { x, y, radius } = diff;
    const sampleRadius = radius + 8; // Sample from slightly outside the removal area

    const startX = Math.floor(x - sampleRadius);
    const startY = Math.floor(y - sampleRadius);
    const size = Math.ceil(sampleRadius * 2);

    const imageData = modifiedCtx.getImageData(startX, startY, size, size);
    const data = imageData.data;
    const w = imageData.width;
    const h = imageData.height;

    const cx = sampleRadius;
    const cy = sampleRadius;

    // Collect edge samples from a ring around the removal area
    const edgeSamples = [];
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 16) {
        const sampleDist = radius + 4;
        const sx = Math.round(cx + Math.cos(angle) * sampleDist);
        const sy = Math.round(cy + Math.sin(angle) * sampleDist);

        if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
            const idx = (sy * w + sx) * 4;
            edgeSamples.push({
                r: data[idx],
                g: data[idx + 1],
                b: data[idx + 2],
                angle: angle
            });
        }
    }

    if (edgeSamples.length === 0) return;

    // Fill the interior by interpolating from edge samples
    for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
            const dist = Math.sqrt(Math.pow(px - cx, 2) + Math.pow(py - cy, 2));

            if (dist <= radius) {
                const idx = (py * w + px) * 4;
                const angle = Math.atan2(py - cy, px - cx);

                // Find nearest edge samples by angle and interpolate
                let totalWeight = 0;
                let r = 0, g = 0, b = 0;

                for (const sample of edgeSamples) {
                    // Weight by angular proximity and add some randomness for texture
                    let angleDiff = Math.abs(angle - sample.angle);
                    if (angleDiff > Math.PI) angleDiff = Math.PI * 2 - angleDiff;

                    const weight = Math.max(0, 1 - angleDiff / Math.PI) + 0.1;
                    totalWeight += weight;
                    r += sample.r * weight;
                    g += sample.g * weight;
                    b += sample.b * weight;
                }

                // Blend more with original as we get closer to edge (feathering)
                const feather = Math.max(0, (dist - radius * 0.6) / (radius * 0.4));
                const origR = data[idx];
                const origG = data[idx + 1];
                const origB = data[idx + 2];

                data[idx] = Math.round((r / totalWeight) * (1 - feather) + origR * feather);
                data[idx + 1] = Math.round((g / totalWeight) * (1 - feather) + origG * feather);
                data[idx + 2] = Math.round((b / totalWeight) * (1 - feather) + origB * feather);
            }
        }
    }

    modifiedCtx.putImageData(imageData, startX, startY);
}

// Interaction handling
function handleTouchInteraction(e) {
    e.preventDefault();
    if (!state.isPlaying) return;

    const touch = e.changedTouches[0];
    const rect = modifiedCanvas.getBoundingClientRect();
    const scaleX = modifiedCanvas.width / rect.width;
    const scaleY = modifiedCanvas.height / rect.height;

    const x = (touch.clientX - rect.left) * scaleX;
    const y = (touch.clientY - rect.top) * scaleY;

    checkDifference(x, y, TOUCH_TOLERANCE, touch.clientX, touch.clientY);
}

function handleInteraction(e) {
    if (!state.isPlaying) return;

    const rect = modifiedCanvas.getBoundingClientRect();
    const scaleX = modifiedCanvas.width / rect.width;
    const scaleY = modifiedCanvas.height / rect.height;

    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    checkDifference(x, y, MOUSE_TOLERANCE, e.clientX, e.clientY);
}

function checkDifference(x, y, tolerance, screenX, screenY) {
    for (const diff of state.differences) {
        if (diff.found) continue;

        const dist = Math.sqrt(Math.pow(x - diff.x, 2) + Math.pow(y - diff.y, 2));
        if (dist <= tolerance + diff.radius) {
            // Found a difference!
            diff.found = true;
            state.foundCount++;
            updateCounter();
            markDifference(diff);
            playDing();

            if (state.foundCount === NUM_DIFFERENCES) {
                gameComplete();
            }
            return;
        }
    }

    // Miss - show feedback
    showMiss(screenX, screenY);
}

function markDifference(diff) {
    const markerRadius = diff.radius + 5;

    // Draw on both canvases
    [originalCtx, modifiedCtx].forEach(ctx => {
        ctx.beginPath();
        ctx.arc(diff.x, diff.y, markerRadius, 0, Math.PI * 2);
        ctx.strokeStyle = '#ff3b30';
        ctx.lineWidth = 3;
        ctx.stroke();
    });
}

function showMiss(screenX, screenY) {
    const marker = document.createElement('div');
    marker.className = 'miss-marker';
    marker.textContent = '\u2717';
    marker.style.left = screenX + 'px';
    marker.style.top = screenY + 'px';
    document.body.appendChild(marker);

    setTimeout(() => marker.remove(), 500);
}

function updateCounter() {
    counter.textContent = `Found: ${state.foundCount}/${NUM_DIFFERENCES}`;
}

function playDing() {
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }

    const now = audioContext.currentTime;

    // Create oscillator for the ding
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();

    osc.connect(gain);
    gain.connect(audioContext.destination);

    // Pleasant bell-like tone
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now); // A5
    osc.frequency.exponentialRampToValueAtTime(1760, now + 0.05); // A6

    // Quick attack, medium decay
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.3, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);

    osc.start(now);
    osc.stop(now + 0.35);
}

function gameComplete() {
    state.isPlaying = false;
    completionMessage.classList.remove('hidden');
    newGameBtn.classList.add('highlight');
}

// Start
init();
