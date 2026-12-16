/* BrakeZone Cockpit v5.0 – Helmcheck.nl (Deel 1/5) */
(function () {
  const canvas = document.getElementById('bzHudCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  if (!ctx.roundRect) {
    ctx.roundRect = function (x, y, w, h, r) {
      const rad = typeof r === 'number' ? r : 0;
      this.beginPath();
      this.moveTo(x + rad, y);
      this.arcTo(x + w, y, x + w, y + h, rad);
      this.arcTo(x + w, y + h, x, y + h, rad);
      this.arcTo(x, y + h, x, y, rad);
      this.arcTo(x, y, x + w, y, rad);
      this.closePath();
    };
  }

  const startBtn = document.getElementById('bzStartBtn');
  const leftBtn = document.getElementById('bzLeftBtn');
  const brakeBtn = document.getElementById('bzBrakeBtn');
  const rightBtn = document.getElementById('bzRightBtn');

  let selectedSpeed = 25;
  let selectedBikeName = 'Legale E-bike / Fatbike (25 km/u)';
  let selectedDecel = 6.5;
  let selectedWeather = 'Droog asfalt';

  let state = 'idle'; // idle | driving | finished
  let currentSpeed = 0;
  let isHoldingBrake = false;
  let isHoldingGas = false;
  let brakeHoldDuration = 0;
  let currentBrakeGrip = 0;
  let roadScroll = 0;

  let triggerDelay = 0;
  let stateStartTime = 0;
  let doorOpenedTime = 0;
  let doorIsOpen = false;
  let doorOpenAngle = 0;
  let speedAtDoorOpen = 0;
  let firstReactionMs = null;

  let playerLaneOffset = 0;
  let targetLaneOffset = 0;
  let hasSwerved = false;

  let parkedCars = [];
  let houses = [];
  let streetPoles = [];
  let raindrops = [];
  let targetCarIndex = 4;
  let triggerDist = 8.2;

  let rearCar = { dist: 24, speedMs: 13.8, honked: false, brakingForPlayer: false, color: '#dc2626' };
  let oncomingCar = { dist: 85, speedMs: 13.8, color: '#1e293b' };

  let lastFrameTime = 0;
  let crashType = '';
  let impactSpeed = 0;
  let hornVisualTimer = 0;

  function playCarHorn() {
    hornVisualTimer = 1.25;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ac = new AudioCtx();
      const now = ac.currentTime;
      const osc1 = ac.createOscillator();
      const osc2 = ac.createOscillator();
      const gain = ac.createGain();
      osc1.type = 'sawtooth';
      osc2.type = 'sawtooth';
      osc1.frequency.setValueAtTime(340, now);
      osc2.frequency.setValueAtTime(425, now);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ac.destination);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.46);
      osc2.stop(now + 0.46);
    } catch (e) {}
  }

  function initRain() {
    raindrops = [];
    for (let i = 0; i < 65; i++) {
      raindrops.push({
        x: Math.random(),
        y: Math.random(),
        len: 10 + Math.random() * 14,
        speed: 1.4 + Math.random() * 0.9
      });
    }
  }

  function initWorld() {
    parkedCars = [];
    houses = [];
    streetPoles = [];
    const carPalette = [
      { body: '#f1f5f9', roof: '#cbd5e1', trim: '#334155' },
      { body: '#334155', roof: '#1e293b', trim: '#0f172a' },
      { body: '#0284c7', roof: '#0369a1', trim: '#0c4a6e' },
      { body: '#475569', roof: '#334155', trim: '#1e293b' },
      { body: '#1e293b', roof: '#0f172a', trim: '#020617' }
    ];
    const brickColors = ['#9a3412', '#7c2d12', '#b45309', '#78350f', '#881337'];

    for (let i = 0; i < 10; i++) {
      const pal = carPalette[i % carPalette.length];
      parkedCars.push({
        dist: 8 + i * 11.5,
        body: pal.body,
        roof: pal.roof,
        trim: pal.trim,
        hintActive: false
      });
      houses.push({
        dist: 6 + i * 10,
        brick: brickColors[i % brickColors.length],
        hasChimney: i % 3 === 0,
        litWindow: i % 2 === 1
      });
      streetPoles.push({ dist: 5 + i * 14 });
    }

    targetCarIndex = 4 + Math.floor(Math.random() * 2);
    triggerDist = 6.5 + Math.random() * 3.8;
    rearCar = { dist: 16 + Math.random() * 14, speedMs: 13.8, honked: false, brakingForPlayer: false, color: '#dc2626' };
    oncomingCar = { dist: 55 + Math.random() * 45, speedMs: 13.8, color: '#1e293b' };
    initRain();
  }
    /* BrakeZone Cockpit v5.0 – Deel 2/5 */
  window.selectBike = function (el) {
    if (state === 'driving') return;
    document.querySelectorAll('#bikeChoice .bz-opt').forEach(b => b.classList.remove('active'));
    el.classList.add('active');
    selectedSpeed = parseFloat(el.getAttribute('data-speed'));
    selectedBikeName = el.getAttribute('data-name');
    window.resetGame();
  };

  window.selectWeather = function (el) {
    if (state === 'driving') return;
    document.querySelectorAll('#weatherChoice .bz-opt').forEach(b => b.classList.remove('active'));
    el.classList.add('active');
    selectedDecel = parseFloat(el.getAttribute('data-decel'));
    selectedWeather = el.getAttribute('data-wname');
    window.resetGame();
  };

  window.resetGame = function () {
    state = 'idle';
    currentSpeed = 0;
    isHoldingBrake = false;
    isHoldingGas = false;
    brakeHoldDuration = 0;
    currentBrakeGrip = 0;
    doorIsOpen = false;
    doorOpenAngle = 0;
    firstReactionMs = null;
    playerLaneOffset = 0;
    targetLaneOffset = 0;
    hasSwerved = false;
    crashType = '';
    impactSpeed = 0;
    hornVisualTimer = 0;
    initWorld();

    const resBox = document.getElementById('bzResultBox');
    if (resBox) resBox.style.display = 'none';
    if (startBtn) startBtn.style.display = 'block';
    if (leftBtn) leftBtn.style.display = 'none';
    if (brakeBtn) brakeBtn.style.display = 'none';
    if (rightBtn) rightBtn.style.display = 'none';
  };

  function startDrive() {
    const now = performance.now();
    window.resetGame();
    state = 'driving';
    currentSpeed = 0;
    stateStartTime = now;
    triggerDelay = 4000 + Math.random() * 8000;

    if (startBtn) startBtn.style.display = 'none';
    if (leftBtn) leftBtn.style.display = 'block';
    if (brakeBtn) brakeBtn.style.display = 'block';
    if (rightBtn) rightBtn.style.display = 'block';
  }

  function setBrake(holding) {
    if (state !== 'driving') return;
    isHoldingBrake = holding;
    if (holding) {
      isHoldingGas = false;
      if (brakeBtn) {
        brakeBtn.className = 'bz-action-btn bz-btn-brake-active';
        brakeBtn.innerText = '🛑 REMT...';
      }
      if (doorIsOpen && firstReactionMs === null) {
        firstReactionMs = Math.round(performance.now() - doorOpenedTime);
      }
    } else {
      brakeHoldDuration = 0;
      currentBrakeGrip = 0;
      if (brakeBtn) {
        brakeBtn.className = 'bz-action-btn bz-btn-brake-idle';
        brakeBtn.innerText = '🛑 REM INHOUDEN';
      }
    }
  }

  function steerLeft() {
    if (state !== 'driving') return;
    targetLaneOffset = Math.max(-1.15, targetLaneOffset - 0.6);
    if (targetLaneOffset < -0.2) {
      hasSwerved = true;
      if (doorIsOpen && firstReactionMs === null) {
        firstReactionMs = Math.round(performance.now() - doorOpenedTime);
      }
    }
  }

  function steerRight() {
    if (state !== 'driving') return;
    targetLaneOffset = Math.min(0, targetLaneOffset + 0.6);
    if (targetLaneOffset >= -0.1) {
      hasSwerved = false;
    }
  }

  if (startBtn) startBtn.addEventListener('pointerdown', e => { e.preventDefault(); startDrive(); });
  if (leftBtn) leftBtn.addEventListener('pointerdown', e => { e.preventDefault(); steerLeft(); });
  if (rightBtn) rightBtn.addEventListener('pointerdown', e => { e.preventDefault(); steerRight(); });
  if (brakeBtn) brakeBtn.addEventListener('pointerdown', e => { e.preventDefault(); setBrake(true); });

  window.addEventListener('pointerup', () => { if (isHoldingBrake) setBrake(false); });
  window.addEventListener('pointercancel', () => { if (isHoldingBrake) setBrake(false); });

  window.addEventListener('keydown', e => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();
    if (e.key === 'ArrowUp') {
      if (state === 'idle' || state === 'finished') startDrive();
      else if (state === 'driving') {
        isHoldingGas = true;
        if (isHoldingBrake) setBrake(false);
      }
    } else if (e.key === 'ArrowDown') {
      if (state === 'driving' && !isHoldingBrake) setBrake(true);
    } else if (e.key === 'ArrowLeft') {
      steerLeft();
    } else if (e.key === 'ArrowRight') {
      steerRight();
    }
  });

  window.addEventListener('keyup', e => {
    if (e.key === 'ArrowUp') isHoldingGas = false;
    if (e.key === 'ArrowDown' && isHoldingBrake) setBrake(false);
  });

  let touchStartX = 0;
  let touchStartY = 0;
  let isTouchingCanvas = false;

  function onTouchStartHud(clientX, clientY) {
    if (state === 'idle' || state === 'finished') {
      startDrive();
      return;
    }
    isTouchingCanvas = true;
    touchStartX = clientX;
    touchStartY = clientY;
    isHoldingGas = true;
    if (isHoldingBrake) setBrake(false);
  }

  function onTouchMoveHud(clientX, clientY) {
    if (!isTouchingCanvas || state !== 'driving') return;
    const dx = clientX - touchStartX;
    const dy = clientY - touchStartY;

    if (dx < -12) {
      targetLaneOffset = Math.max(-1.15, Math.min(0, (dx / 80) - 0.08));
      if (targetLaneOffset < -0.2) {
        hasSwerved = true;
        if (doorIsOpen && firstReactionMs === null) {
          firstReactionMs = Math.round(performance.now() - doorOpenedTime);
        }
      }
    } else if (dx > 12) {
      targetLaneOffset = Math.min(0, targetLaneOffset + 0.09);
      if (targetLaneOffset >= -0.1) hasSwerved = false;
    }

    if (dy > 22) {
      if (!isHoldingBrake) setBrake(true);
    } else if (dy < 8 && isHoldingBrake) {
      setBrake(false);
      isHoldingGas = true;
    }
  }

  canvas.addEventListener('touchstart', e => {
    e.preventDefault();
    if (e.touches.length > 0) onTouchStartHud(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: false });

  canvas.addEventListener('touchmove', e => {
    e.preventDefault();
    if (e.touches.length > 0) onTouchMoveHud(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: false });

  canvas.addEventListener('touchend', e => {
    e.preventDefault();
    isTouchingCanvas = false;
    isHoldingGas = false;
    if (isHoldingBrake) setBrake(false);
  }, { passive: false });

  canvas.addEventListener('mousedown', e => onTouchStartHud(e.clientX, e.clientY));
  window.addEventListener('mousemove', e => { if (isTouchingCanvas) onTouchMoveHud(e.clientX, e.clientY); });
  window.addEventListener('mouseup', () => {
    if (isTouchingCanvas) {
      isTouchingCanvas = false;
      isHoldingGas = false;
      if (isHoldingBrake) setBrake(false);
    }
  });
  /* BrakeZone Cockpit v5.0 – Deel 3/6 */
  function showResults() {
    const box = document.getElementById('bzResultBox');
    const title = document.getElementById('bzResTitle');
    const sub = document.getElementById('bzResSub');
    const ghostBox = document.getElementById('bzGhostBox');

    const reactText = firstReactionMs !== null
      ? (firstReactionMs / 1000).toFixed(2).replace('.', ',') + ' sec'
      : (isHoldingBrake ? 'Al vooraf geremd' : 'Niet geremd');

    document.getElementById('statReact').innerText = reactText;
    document.getElementById('statSpeedAtDoor').innerText = Math.round(speedAtDoorOpen) + ' km/u';
    document.getElementById('statImpact').innerText = impactSpeed > 0 ? impactSpeed + ' km/u' : 'Veilig (0 km/u)';

    if (crashType === 'rear_car') {
      box.className = 'result res-rood';
      title.innerText = '💥 AANGEREDEN VAN LINKSACHTER!';
      sub.innerText = 'De auto linksachter toeterde en remde nog, maar kon je niet meer ontwijken toen je ineens van het fietspad stuurde.';
      ghostBox.style.display = 'block';
      ghostBox.innerHTML = '<strong>💡 Verkeersles:</strong> Check altijd eerst de koplampen in je linker stuurspiegel voordat je naar links uitwijkt.';
    } else if (crashType === 'oncoming') {
      box.className = 'result res-rood';
      title.innerText = '💥 FRONTALE BOTSING MET TEGENLIGGER!';
      sub.innerText = 'Je week te ver uit naar de linker rijbaan (50 km/u) recht op een tegemoetkomende auto af.';
      ghostBox.style.display = 'block';
      ghostBox.innerHTML = '<strong>💡 Verkeersles:</strong> Blijf bij uitwijken zo dicht mogelijk langs de middenlijn en stuur direct terug naar rechts.';
    } else if (crashType === 'door') {
      box.className = 'result res-rood';
      title.innerText = '💥 BOTSING TEGEN AUTODEUR (' + impactSpeed + ' km/u)';
      sub.innerText = 'Het portier zwaaide onverwacht open op ' + triggerDist.toFixed(1).replace('.', ',') + ' meter bij ' + Math.round(speedAtDoorOpen) + ' km/u op ' + selectedWeather.toLowerCase() + '.';
      ghostBox.style.display = 'block';
      ghostBox.innerHTML = selectedSpeed > 25
        ? '<strong>⚡ Verschil tussen 38 en 25 km/u:</strong> Bij 38 km/u leg je ruim 10,5 meter per seconde af. Door langs geparkeerde auto\'s even bij te remmen (⬇️) houd je controle.'
        : '<strong>🪖 Verschil van een fietshelm (EN 1078):</strong> Bij een klap tegen een autodeur verlaagt een fietshelm de kans op ernstig hersenletsel met ruim 60%.';
    } else {
      box.className = 'result res-groen';
      title.innerText = hasSwerved ? '✅ VEILIG ONTWEKEN EN DOORGEREDEN!' : '✅ OP TIJD GEREMD EN VEILIG!';
      sub.innerText = 'Uitstekend geanticipeerd en gereageerd op ' + selectedWeather.toLowerCase() + '!';
      ghostBox.style.display = 'none';
    }

    const shareUrl = 'https://helmcheck.nl/info/remweg-reactie-simulator.html';
    const shareText = impactSpeed > 0
      ? '🚨 *BrakeZone Verkeerssimulator*\n\nIk reed op een *' + selectedBikeName + '* (' + selectedWeather + '), maar ging onderuit (' + title.innerText + ')!\n\nTest jouw reactie & spiegelcheck:\n' + shareUrl
      : '🚲 *BrakeZone Verkeerssimulator*\n\nIk ontweek het openslaande autoportier in druk verkeer op een *' + selectedBikeName + '*!\n\nTest het zelf:\n' + shareUrl;

    document.getElementById('bzWaShare').href = 'https://api.whatsapp.com' + '/send?text=' + encodeURIComponent(shareText);

    if (startBtn) {
      startBtn.style.display = 'block';
      startBtn.innerText = '↻ NOG EEN KEER PROBEREN (Of druk op ⬆️)';
    }
    if (leftBtn) leftBtn.style.display = 'none';
    if (brakeBtn) brakeBtn.style.display = 'none';
    if (rightBtn) rightBtn.style.display = 'none';
    box.style.display = 'block';
  }
    /* BrakeZone Cockpit v5.0 – Deel 4/7 */
  function drawCloud(x, y, scale) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.arc(x, y, 16 * scale, 0, Math.PI * 2);
    ctx.arc(x + 14 * scale, y - 5 * scale, 20 * scale, 0, Math.PI * 2);
    ctx.arc(x + 30 * scale, y, 15 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawCockpit(now) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    if (canvas.width !== Math.round(rect.width * dpr)) {
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    if (state === 'driving' && currentSpeed > 15) {
      const vib = (currentSpeed / 38) * (isHoldingBrake ? 1.8 : 0.65);
      ctx.translate((Math.random() - 0.5) * vib, (Math.random() - 0.5) * vib);
    }

    const w = rect.width;
    const h = rect.height;
    const isWet = selectedWeather.includes('Nat');

    const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.27);
    skyGrad.addColorStop(0, isWet ? '#1e293b' : '#0284c7');
    skyGrad.addColorStop(1, isWet ? '#64748b' : '#bae6fd');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h * 0.27);

    if (!isWet) {
      drawCloud(w * 0.16, h * 0.09, 0.85);
      drawCloud(w * 0.62, h * 0.07, 1.05);
      drawCloud(w * 0.84, h * 0.12, 0.7);
    }

    const horizonY = h * 0.25;
    const centerX = w * 0.38;
    const bottomHalfW = Math.min(w * 0.36, 195);
    const topHalfW = bottomHalfW * 0.11;

    ctx.fillStyle = isWet ? '#0f3d22' : '#15803d';
    for (let tx = 0; tx < w; tx += 22) {
      const th = 10 + ((tx * 7) % 12);
      ctx.beginPath();
      ctx.arc(tx + 10, horizonY - 2, th, 0, Math.PI * 2);
      ctx.fill();
    }

    const grassGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    grassGrad.addColorStop(0, isWet ? '#14532d' : '#16a34a');
    grassGrad.addColorStop(1, isWet ? '#052e16' : '#22c55e');
    ctx.fillStyle = grassGrad;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(centerX - topHalfW, horizonY);
    ctx.lineTo(centerX - bottomHalfW, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(centerX - topHalfW * 1.06, horizonY - 2);
    ctx.lineTo(centerX - bottomHalfW * 1.06, h - 22);
    ctx.moveTo(centerX - topHalfW * 1.06, horizonY - 5);
    ctx.lineTo(centerX - bottomHalfW * 1.06, h - 36);
    ctx.stroke();

    for (let i = 0; i < 14; i++) {
      const rawT = ((i + roadScroll) % 14) / 14;
      const perspT = rawT * rawT;
      const py = horizonY + (h - horizonY) * perspT;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * perspT;
      const px = centerX - halfW * 1.06 - (2 + perspT * 4);
      const postH = 6 + perspT * 28;
      ctx.fillStyle = '#451a03';
      ctx.fillRect(px, py - postH, 2.5 + perspT * 4, postH);
    }

    const roadGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    roadGrad.addColorStop(0, isWet ? '#0f172a' : '#334155');
    roadGrad.addColorStop(1, isWet ? '#1e293b' : '#475569');
    ctx.fillStyle = roadGrad;
    ctx.beginPath();
    ctx.moveTo(centerX - topHalfW, horizonY);
    ctx.lineTo(centerX + topHalfW * 0.22, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 0.22, h);
    ctx.lineTo(centerX - bottomHalfW, h);
    ctx.closePath();
    ctx.fill();

    const cycleGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    cycleGrad.addColorStop(0, isWet ? '#6b1414' : '#991b1b');
    cycleGrad.addColorStop(1, isWet ? '#881337' : '#dc2626');
    ctx.fillStyle = cycleGrad;
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 0.22, horizonY);
    ctx.lineTo(centerX + topHalfW * 0.72, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 0.72, h);
    ctx.lineTo(centerX + bottomHalfW * 0.22, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isWet ? '#334155' : '#64748b';
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 0.72, horizonY);
    ctx.lineTo(centerX + topHalfW * 1.18, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 1.18, h);
    ctx.lineTo(centerX + bottomHalfW * 0.72, h);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(centerX - topHalfW, horizonY);
    ctx.lineTo(centerX - bottomHalfW, h);
    ctx.moveTo(centerX + topHalfW * 0.72, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 0.72, h);
    ctx.stroke();

    for (let i = 0; i < 14; i++) {
      const rawT = ((i + roadScroll) % 14) / 14;
      const perspT = rawT * rawT;
      const y = horizonY + (h - horizonY) * perspT;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * perspT;
      ctx.fillStyle = 'rgba(255,255,255,' + (0.2 + perspT * 0.65) + ')';
      ctx.fillRect(centerX - halfW * 0.38, y, 2 + perspT * 2.5, 3 + perspT * 11);
      ctx.fillRect(centerX + halfW * 0.21, y, 1.5 + perspT * 2, 3 + perspT * 10);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.22 + perspT * 0.6) + ')';
      ctx.fillRect(centerX + halfW * 0.72, y, halfW * 0.46, 1.5 + perspT * 2);
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 1.18, horizonY);
    ctx.lineTo(centerX + topHalfW * 1.22, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 1.22, h);
    ctx.lineTo(centerX + bottomHalfW * 1.18, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isWet ? '#64748b' : '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 1.22, horizonY);
    ctx.lineTo(centerX + topHalfW * 1.56, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 1.56, h);
    ctx.lineTo(centerX + bottomHalfW * 1.22, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isWet ? '#14532d' : '#16a34a';
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 1.56, horizonY);
    ctx.lineTo(w, horizonY);
    ctx.lineTo(w, h);
    ctx.lineTo(centerX + bottomHalfW * 1.56, h);
    ctx.closePath();
    ctx.fill();
        /* BrakeZone Cockpit v5.0 – Deel 5/7 */
    const eyeY = h - 50;
    const maxView = 68;

    for (let i = streetPoles.length - 1; i >= 0; i--) {
      const sp = streetPoles[i];
      if (sp.dist < -4 || sp.dist > maxView) continue;
      const norm = 1 - sp.dist / maxView;
      const p = norm * norm;
      const baseY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const poleX = centerX + halfW * 1.24;
      const poleH = 26 + p * 125;

      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5 + p * 3.5;
      ctx.beginPath();
      ctx.moveTo(poleX, baseY);
      ctx.lineTo(poleX, baseY - poleH);
      ctx.lineTo(poleX - (6 + p * 22), baseY - poleH - (2 + p * 6));
      ctx.stroke();

      ctx.fillStyle = isWet ? '#fef08a' : '#e2e8f0';
      ctx.fillRect(poleX - (9 + p * 28), baseY - poleH - (2 + p * 6), 5 + p * 10, 2 + p * 4);
    }

    for (let i = houses.length - 1; i >= 0; i--) {
      const hs = houses[i];
      if (hs.dist < -6 || hs.dist > maxView) continue;
      const norm = 1 - hs.dist / maxView;
      const p = norm * norm;
      const baseY = horizonY + (eyeY - horizonY) * p;
      const gardenX = centerX + (topHalfW + (bottomHalfW - topHalfW) * p) * 1.56;
      const houseX = gardenX + 10 + p * 38;
      const houseW = 38 + p * 145;
      const houseH = 34 + p * 138;

      ctx.fillStyle = '#15803d';
      ctx.fillRect(gardenX + 2, baseY - (6 + p * 17), 8 + p * 28, 6 + p * 17);

      ctx.fillStyle = hs.brick;
      ctx.fillRect(houseX, baseY - houseH, houseW, houseH);

      if (hs.hasChimney) {
        ctx.fillStyle = '#7c2d12';
        ctx.fillRect(houseX + houseW * 0.22, baseY - houseH * 1.38, 4 + p * 12, 8 + p * 22);
      }

      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(houseX - 4 * p, baseY - houseH);
      ctx.lineTo(houseX + houseW * 0.45, baseY - houseH * 1.34);
      ctx.lineTo(houseX + houseW, baseY - houseH);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(houseX - 3 * p, baseY - houseH, houseW + 3 * p, 1.5 + p * 3);

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(houseX + 5 + p * 12, baseY - houseH * 0.34, 6 + p * 18, houseH * 0.34);

      ctx.fillStyle = hs.litWindow ? '#fef08a' : '#334155';
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1 + p * 1.5;
      const winW = 8 + p * 24;
      const winH = 10 + p * 32;
      ctx.fillRect(houseX + 6 + p * 14, baseY - houseH * 0.82, winW, winH);
      ctx.strokeRect(houseX + 6 + p * 14, baseY - houseH * 0.82, winW, winH);
      ctx.fillRect(houseX + 18 + p * 44, baseY - houseH * 0.42, winW, winH);
      ctx.strokeRect(houseX + 18 + p * 44, baseY - houseH * 0.42, winW, winH);
    }

    for (let i = parkedCars.length - 1; i >= 0; i--) {
      const car = parkedCars[i];
      if (car.dist < -5 || car.dist > maxView) continue;
      const norm = 1 - car.dist / maxView;
      const p = norm * norm;
      const carBaseY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const bayLeftX = centerX + halfW * 0.74;
      const carW = halfW * 0.42;
      const carH = 13 + p * 50;

      ctx.fillStyle = 'rgba(2, 6, 23, 0.52)';
      ctx.fillRect(bayLeftX - 2, carBaseY - 2, carW + 4, 4);
      ctx.fillStyle = '#090d16';
      ctx.fillRect(bayLeftX + carW * 0.08, carBaseY - 4, carW * 0.18, 5);
      ctx.fillRect(bayLeftX + carW * 0.74, carBaseY - 4, carW * 0.18, 5);

      ctx.fillStyle = car.body;
      ctx.beginPath();
      ctx.roundRect(bayLeftX, carBaseY - carH * 0.58, carW, carH * 0.55, 3 + p * 4);
      ctx.fill();

      ctx.fillStyle = car.roof;
      ctx.beginPath();
      ctx.roundRect(bayLeftX + carW * 0.12, carBaseY - carH, carW * 0.76, carH * 0.46, 3 + p * 5);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(bayLeftX + carW * 0.18, carBaseY - carH * 0.92, carW * 0.64, carH * 0.34, 2 + p * 2);
      ctx.fill();
      ctx.fillStyle = car.body;
      ctx.fillRect(bayLeftX - carW * 0.08, carBaseY - carH * 0.62, carW * 0.08, carH * 0.1);

      ctx.fillStyle = car.trim;
      ctx.fillRect(bayLeftX + carW * 0.04, carBaseY - carH * 0.16, carW * 0.92, carH * 0.12);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(bayLeftX + carW * 0.36, carBaseY - carH * 0.28, carW * 0.28, carH * 0.09);

      ctx.fillStyle = car.hintActive ? '#ff2a2a' : '#991b1b';
      ctx.fillRect(bayLeftX + carW * 0.06, carBaseY - carH * 0.48, carW * 0.18, carH * 0.12);
      ctx.fillRect(bayLeftX + carW * 0.76, carBaseY - carH * 0.48, carW * 0.18, carH * 0.12);

      if (i === targetCarIndex && doorOpenAngle > 0.02) {
        const swingW = carW * 0.5 * doorOpenAngle;
        const doorBottomY = carBaseY - carH * 0.14;
        const doorTopY = carBaseY - carH * 0.84;
        const doorH = doorBottomY - doorTopY;

        if (doorOpenAngle > 0.35) {
          ctx.fillStyle = '#1e293b';
          ctx.beginPath();
          ctx.arc(bayLeftX - swingW * 0.32, doorTopY + doorH * 0.25, 3 + p * 8, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = car.body;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(bayLeftX, doorBottomY);
        ctx.lineTo(bayLeftX - swingW, doorBottomY + p * 4);
        ctx.lineTo(bayLeftX - swingW, doorTopY + p * 3);
        ctx.lineTo(bayLeftX, doorTopY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(148, 163, 184, 0.4)';
        ctx.fillRect(bayLeftX - swingW * 0.85, doorTopY + doorH * 0.1, swingW * 0.7, doorH * 0.35);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(bayLeftX - swingW, doorBottomY - doorH * 0.35, 2.5 + p * 2, doorH * 0.25);
      }
    }
        /* BrakeZone Cockpit v5.0 – Deel 6/7 */
    if (oncomingCar.dist > -12 && oncomingCar.dist < maxView) {
      const norm = 1 - oncomingCar.dist / maxView;
      const p = Math.max(0, norm * norm);
      const ocY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const ocW = halfW * 0.46;
      const ocH = 14 + p * 52;
      const ocX = centerX - halfW * 0.92;

      ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
      ctx.fillRect(ocX - 2, ocY - 2, ocW + 4, 4);

      ctx.fillStyle = oncomingCar.color;
      ctx.beginPath();
      ctx.roundRect(ocX, ocY - ocH * 0.58, ocW, ocH * 0.55, 3 + p * 4);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(ocX + ocW * 0.12, ocY - ocH, ocW * 0.76, ocH * 0.46, 3 + p * 5);
      ctx.fill();

      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(ocX + ocW * 0.18, ocY - ocH * 0.9, ocW * 0.64, ocH * 0.32);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(ocX + ocW * 0.32, ocY - ocH * 0.32, ocW * 0.36, ocH * 0.16);

      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(ocX + ocW * 0.2, ocY - ocH * 0.28, 2 + p * 4.5, 0, Math.PI * 2);
      ctx.arc(ocX + ocW * 0.8, ocY - ocH * 0.28, 2 + p * 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (rearCar.dist <= 2 && rearCar.dist > -maxView) {
      const fwdDist = -rearCar.dist;
      const norm = 1 - fwdDist / maxView;
      const p = Math.max(0, Math.min(1.15, norm * norm));
      const rcY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const rcW = halfW * 0.44;
      const rcH = 14 + p * 52;
      const rcX = centerX - halfW * 0.32;

      ctx.fillStyle = rearCar.color;
      ctx.beginPath();
      ctx.roundRect(rcX, rcY - rcH * 0.58, rcW, rcH * 0.55, 3 + p * 4);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(rcX + rcW * 0.12, rcY - rcH, rcW * 0.76, rcH * 0.46, 3 + p * 5);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(rcX + rcW * 0.18, rcY - rcH * 0.9, rcW * 0.64, rcH * 0.32);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(rcX + rcW * 0.36, rcY - rcH * 0.28, rcW * 0.28, rcH * 0.09);

      ctx.fillStyle = rearCar.brakingForPlayer ? '#ff1e1e' : '#991b1b';
      ctx.fillRect(rcX + rcW * 0.08, rcY - rcH * 0.45, rcW * 0.2, rcH * 0.12);
      ctx.fillRect(rcX + rcW * 0.72, rcY - rcH * 0.45, rcW * 0.2, rcH * 0.12);
    }

    if (isWet) {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.38)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      raindrops.forEach(rd => {
        const rx = rd.x * w;
        const ry = rd.y * h;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 2, ry + rd.len);
      });
      ctx.stroke();
    }

    const steerShift = playerLaneOffset * (bottomHalfW * 0.72);
    const barCenterX = centerX + bottomHalfW * 0.47 + steerShift;
    const barY = h - 40 + (isHoldingBrake ? 6 : 0);

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 75, barY + 6);
    ctx.quadraticCurveTo(barCenterX - 30, barY + 38, barCenterX, barY + 45);
    ctx.moveTo(barCenterX + 75, barY + 6);
    ctx.quadraticCurveTo(barCenterX + 30, barY + 38, barCenterX, barY + 45);
    ctx.stroke();

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(barCenterX - 98, barY + 12);
    ctx.quadraticCurveTo(barCenterX, barY - 12, barCenterX + 98, barY + 12);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(barCenterX + 52, barY - 6, 7, Math.PI, 0);
    ctx.fill();

    ctx.strokeStyle = selectedSpeed > 30 ? '#dc2626' : '#0284c7';
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 106, barY + 14);
    ctx.lineTo(barCenterX - 68, barY + 5);
    ctx.moveTo(barCenterX + 68, barY + 5);
    ctx.lineTo(barCenterX + 106, barY + 14);
    ctx.stroke();

    const pull = isHoldingBrake ? 7 : 0;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 66, barY + 2);
    ctx.lineTo(barCenterX - 96, barY + 4 + pull);
    ctx.moveTo(barCenterX + 66, barY + 2);
    ctx.lineTo(barCenterX + 96, barY + 4 + pull);
    ctx.stroke();

    ctx.fillStyle = '#020617';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(barCenterX - 42, barY - 38, 84, 38, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = currentSpeed > 30 ? '#f87171' : '#38bdf8';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(Math.round(currentSpeed) + ' km/u', barCenterX, barY - 17);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(barCenterX - 32, barY - 11, 64, 5);
    if (isHoldingBrake) {
      const gripRatio = Math.min(1, currentBrakeGrip / 1.2);
      ctx.fillStyle = gripRatio > 0.75 ? '#ef4444' : '#f59e0b';
      ctx.fillRect(barCenterX - 32, barY - 11, 64 * gripRatio, 5);
    }
        /* BrakeZone Cockpit v5.0 – Deel 7/7 */
    const mirW = 78;
    const mirH = 48;
    const mirX = Math.max(10, barCenterX - 124);
    const mirY = barY - 60;

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 84, barY + 4);
    ctx.lineTo(mirX + mirW * 0.65, mirY + mirH);
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(mirX, mirY, mirW, mirH, 10);
    ctx.clip();

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(mirX, mirY, mirW, mirH);
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(mirX + 26, mirY + 12);
    ctx.lineTo(mirX + 52, mirY + 12);
    ctx.lineTo(mirX + mirW, mirY + mirH);
    ctx.lineTo(mirX, mirY + mirH);
    ctx.closePath();
    ctx.fill();

    if (rearCar.dist > 0 && rearCar.dist < 26) {
      const mNorm = 1 - rearCar.dist / 26;
      const mp = mNorm * mNorm;
      const rcW = 10 + mp * 36;
      const rcH = 8 + mp * 22;
      const rcX = mirX + mirW * 0.5 - rcW * 0.5;
      const rcY = mirY + 14 + mp * 18;

      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.roundRect(rcX, rcY, rcW, rcH, 3);
      ctx.fill();

      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(rcX + rcW * 0.22, rcY + rcH * 0.65, 1.5 + mp * 3, 0, Math.PI * 2);
      ctx.arc(rcX + rcW * 0.78, rcY + rcH * 0.65, 1.5 + mp * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = hornVisualTimer > 0 ? '#ef4444' : '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(mirX, mirY, mirW, mirH, 10);
    ctx.stroke();

    if (hornVisualTimer > 0) {
      ctx.fillStyle = '#ef4444';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('TOET! AUTO LINKS!', mirX, mirY - 6);
    }

    if (state === 'idle') {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.76)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Check je spiegel links', w * 0.5, h * 0.38);
      ctx.fillText('& let op de auto\'s rechts', w * 0.5, h * 0.38 + 22);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('Sleep met je vinger over dit scherm', w * 0.5, h * 0.38 + 50);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '12px sans-serif';
      ctx.fillText('of gebruik pijltjestoetsen (⬆️ ⬇️ ⬅️ ➡️)', w * 0.5, h * 0.38 + 70);
    }

    ctx.restore();
  }

  function cockpitLoop(now) {
    if (!lastFrameTime) lastFrameTime = now;
    const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
    lastFrameTime = now;

    if (hornVisualTimer > 0) hornVisualTimer = Math.max(0, hornVisualTimer - dt);
    playerLaneOffset += (targetLaneOffset - playerLaneOffset) * 10 * dt;

    if (selectedWeather.includes('Nat')) {
      raindrops.forEach(rd => {
        rd.y += rd.speed * dt;
        rd.x -= 0.12 * dt;
        if (rd.y > 1) {
          rd.y = -0.05;
          rd.x = Math.random();
        }
      });
    }

    if (state === 'driving') {
      if (isHoldingBrake) {
        brakeHoldDuration += dt;
        currentBrakeGrip = Math.min(1.2, 0.35 + brakeHoldDuration * 1.6);
        const baseDecel = selectedSpeed > 30 ? selectedDecel * 0.85 : selectedDecel;
        currentSpeed = Math.max(0, currentSpeed - baseDecel * currentBrakeGrip * 3.6 * dt);
      } else {
        const isHeavyFatbike = selectedBikeName.toLowerCase().includes('fatbike');
        let accelRate = 0;

        if (currentSpeed < 7) {
          accelRate = isHeavyFatbike ? 6.5 : 8.5;
        } else if (currentSpeed < 16) {
          accelRate = isHoldingGas ? 16.0 : 12.0;
        } else {
          accelRate = isHoldingGas ? 11.5 : 7.5;
        }

        if (currentSpeed < selectedSpeed) {
          currentSpeed = Math.min(selectedSpeed, currentSpeed + accelRate * dt);
        }
      }

      const vMs = currentSpeed / 3.6;
      roadScroll = (roadScroll + vMs * dt * 1.2) % 14;

      parkedCars.forEach((c, idx) => {
        c.dist -= vMs * dt;
        if (c.dist < -6 && idx !== targetCarIndex) c.dist += 115;
      });

      houses.forEach(hs => {
        hs.dist -= vMs * dt;
        if (hs.dist < -8) hs.dist += 100;
      });

      streetPoles.forEach(sp => {
        sp.dist -= vMs * dt;
        if (sp.dist < -6) sp.dist += 140;
      });

      oncomingCar.dist -= (oncomingCar.speedMs + vMs) * dt;
      if (oncomingCar.dist < -12) {
        oncomingCar.dist = 65 + Math.random() * 45;
      }

      if (hasSwerved && rearCar.dist > 0 && rearCar.dist < 14) {
        rearCar.brakingForPlayer = true;
        rearCar.speedMs = Math.max(vMs + 1, rearCar.speedMs - 9.0 * dt);
        if (!rearCar.honked) {
          rearCar.honked = true;
          playCarHorn();
        }
      } else {
        rearCar.brakingForPlayer = false;
        rearCar.speedMs += (13.8 - rearCar.speedMs) * 2 * dt;
      }

      rearCar.dist -= (rearCar.speedMs - vMs) * dt;
      if (rearCar.dist < -55) {
        rearCar.dist = 20 + Math.random() * 16;
        rearCar.honked = false;
      }

      const elapsed = now - stateStartTime;
      if (!doorIsOpen && elapsed >= triggerDelay - 700) {
        parkedCars[targetCarIndex].hintActive = true;
      }
      if (!doorIsOpen && elapsed >= triggerDelay) {
        parkedCars[targetCarIndex].dist = triggerDist;
        doorIsOpen = true;
        doorOpenedTime = now;
        speedAtDoorOpen = currentSpeed;
      }

      if (playerLaneOffset < -0.85 && oncomingCar.dist <= 1.8 && oncomingCar.dist >= -1.8) {
        crashType = 'oncoming';
        impactSpeed = Math.round(currentSpeed + 50);
        currentSpeed = 0;
        state = 'finished';
        showResults();
      }

      if (hasSwerved && playerLaneOffset < -0.25 && rearCar.dist <= 2.2 && rearCar.dist >= -2.8) {
        crashType = 'rear_car';
        impactSpeed = Math.max(Math.round(currentSpeed), Math.round(rearCar.speedMs * 3.6));
        currentSpeed = 0;
        state = 'finished';
        showResults();
      }

      if (doorIsOpen && state === 'driving') {
        doorOpenAngle = Math.min(1, doorOpenAngle + 7.5 * dt);
        const targetCar = parkedCars[targetCarIndex];

        if (!hasSwerved && targetCar.dist <= 1.2 && targetCar.dist >= -1.2 && currentSpeed > 3) {
          crashType = 'door';
          impactSpeed = Math.round(currentSpeed);
          currentSpeed = 0;
          state = 'finished';
          showResults();
        } else if (targetCar.dist < -1.8 || (isHoldingBrake && currentSpeed <= 0.5 && targetCar.dist > 1.2)) {
          currentSpeed = 0;
          state = 'finished';
          showResults();
        }
      }
    }

    drawCockpit(now);
    requestAnimationFrame(cockpitLoop);
  }

  initWorld();
  requestAnimationFrame(cockpitLoop);
})();
