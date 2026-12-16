/* BrakeZone Cockpit v8.0 – Ultra-Detail 1.45m Ooghoogte & Doorlopende Rit (Deel 1/12) */
(function () {
  const canvas = document.getElementById('bzHudCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });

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
  let selectedDecel = 6.8;
  let selectedWeather = 'Droog asfalt';

  let state = 'idle'; // idle | driving | finished
  let currentSpeed = 0;
  let isHoldingBrake = false;
  let isHoldingGas = false;
  let brakeHoldDuration = 0;
  let currentBrakeRatio = 0;
  let roadScroll = 0;

  // Doorlopende rit: eerst optioneel zebrapad, daarna altijd het portier-scenario
  let zebraCompleted = false;
  let doorTriggered = false;
  let stateStartTime = 0;
  let zebraTriggerTime = 0;
  let doorMinTime = 0;
  let hazardOpenedTime = 0;
  let speedAtHazard = 0;
  let firstReactionMs = null;

  let playerLaneOffset = 0;
  let targetLaneOffset = 0;
  let hasSwerved = false;

  let parkedVehicles = [];
  let houses = [];
  let parkTrees = [];
  let fencePosts = [];
  let raindrops = [];
  let targetCarIndex = -1;
  let doorOpenAngle = 0;

  let zebra = {
    active: false,
    dist: 140,
    hasPedestrian: false,
    pedX: 1.32,
    pedWalkPhase: 0,
    pedColor: '#0284c7',
    crossed: false,
    clearedByPlayer: false
  };

  let rearCars = [];
  let oncomingCars = [];

  let lastFrameTime = 0;
  let crashType = '';
  let impactSpeed = 0;
  let hornVisualTimer = 0;
    /* BrakeZone Cockpit v8.0 – Deel 2/12 */
  function playCarHorn() {
    hornVisualTimer = 1.3;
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
    for (let i = 0; i < 85; i++) {
      raindrops.push({
        x: Math.random(),
        y: Math.random(),
        len: 12 + Math.random() * 14,
        speed: 1.65 + Math.random() * 0.95
      });
    }
  }

  function createVehicleSpec(index) {
    // Ca. 1 op 60 kans op een hoge bestelbus (en minstens 1 busje in de straat voor realistisch zichtblokkade-effect)
    const isVan = (Math.random() < (1 / 60)) || (index === 5);
    const carPalette = [
      { body: '#f8fafc', mid: '#e2e8f0', dark: '#94a3b8', trim: '#1e293b' },
      { body: '#334155', mid: '#1e293b', dark: '#0f172a', trim: '#020617' },
      { body: '#0284c7', mid: '#0369a1', dark: '#075985', trim: '#0f172a' },
      { body: '#475569', mid: '#334155', dark: '#1e293b', trim: '#090d16' },
      { body: '#1e293b', mid: '#0f172a', dark: '#020617', trim: '#000000' },
      { body: '#991b1b', mid: '#7f1d1d', dark: '#450a0a', trim: '#0f172a' }
    ];
    const vanPalette = [
      { body: '#ffffff', mid: '#e2e8f0', dark: '#94a3b8', trim: '#1e293b' },
      { body: '#cbd5e1', mid: '#94a3b8', dark: '#475569', trim: '#0f172a' },
      { body: '#1e293b', mid: '#0f172a', dark: '#020617', trim: '#000000' }
    ];
    const pal = isVan ? vanPalette[index % vanPalette.length] : carPalette[index % carPalette.length];
    return {
      dist: 10 + index * 11.5,
      isVan: isVan,
      body: pal.body,
      mid: pal.mid,
      dark: pal.dark,
      trim: pal.trim,
      hintActive: false
    };
  }

  function initWorld() {
    parkedVehicles = [];
    houses = [];
    parkTrees = [];
    fencePosts = [];
    targetCarIndex = -1;
    doorOpenAngle = 0;

    const brickPalette = [
      { main: '#9a3412', shade: '#7c2d12', roof: '#1e293b' },
      { main: '#7c2d12', shade: '#581c0c', roof: '#0f172a' },
      { main: '#b45309', shade: '#92400e', roof: '#334155' },
      { main: '#881337', shade: '#4c0519', roof: '#1e293b' }
    ];

    for (let i = 0; i < 14; i++) {
      parkedVehicles.push(createVehicleSpec(i));
    }

    for (let i = 0; i < 14; i++) {
      const bp = brickPalette[i % brickPalette.length];
      houses.push({
        dist: 6 + i * 10,
        main: bp.main,
        shade: bp.shade,
        roof: bp.roof,
        hasChimney: i % 3 === 0,
        litWindow: i % 2 === 1
      });
    }

    // Vaste wereld-coördinaten voor de hekpalen langs het park (glijden nooit meer!)
    for (let i = 0; i < 36; i++) {
      fencePosts.push({ dist: 2 + i * 4.0 });
    }

    for (let i = 0; i < 18; i++) {
      parkTrees.push({
        dist: 4 + i * 7.5,
        lateral: 1.25 + (i % 3) * 0.45 + Math.random() * 0.25,
        scale: 0.85 + (i % 4) * 0.14,
        hueShift: i % 2 === 0
      });
    }

    rearCars = [
      { dist: 14, speedMs: 13.8, honked: false, braking: false, body: '#dc2626', dark: '#7f1d1d' },
      { dist: 38, speedMs: 13.8, honked: false, braking: false, body: '#1d4ed8', dark: '#1e3a8a' },
      { dist: 64, speedMs: 13.8, honked: false, braking: false, body: '#334155', dark: '#0f172a' }
    ];

    oncomingCars = [
      { dist: 46, speedMs: 13.8, braking: false, body: '#1e293b', dark: '#090d16' },
      { dist: 88, speedMs: 13.8, braking: false, body: '#475569', dark: '#1e293b' },
      { dist: 132, speedMs: 13.8, braking: false, body: '#0f172a', dark: '#020617' }
    ];

    zebraCompleted = false;
    doorTriggered = false;
    zebra = {
      active: false,
      dist: 140,
      hasPedestrian: false,
      pedX: 1.32,
      pedWalkPhase: 0,
      pedColor: '#0284c7',
      crossed: false,
      clearedByPlayer: false
    };

    initRain();
  }
    /* BrakeZone Cockpit v8.0 – Deel 3/12 */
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
    currentBrakeRatio = 0;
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
    zebraTriggerTime = 2400 + Math.random() * 2000;
    doorMinTime = 7800 + Math.random() * 3500;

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
      if (doorTriggered && firstReactionMs === null) {
        firstReactionMs = Math.round(performance.now() - hazardOpenedTime);
      }
    } else {
      brakeHoldDuration = 0;
      currentBrakeRatio = 0;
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
      if (doorTriggered && firstReactionMs === null) {
        firstReactionMs = Math.round(performance.now() - hazardOpenedTime);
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
        if (doorTriggered && firstReactionMs === null) {
          firstReactionMs = Math.round(performance.now() - hazardOpenedTime);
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
    /* BrakeZone Cockpit v8.0 – Deel 4/12 */
  function showResults() {
    const box = document.getElementById('bzResultBox');
    const title = document.getElementById('bzResTitle');
    const sub = document.getElementById('bzResSub');
    const ghostBox = document.getElementById('bzGhostBox');

    const reactText = firstReactionMs !== null
      ? (firstReactionMs / 1000).toFixed(2).replace('.', ',') + ' sec'
      : (isHoldingBrake ? 'Al vooraf geremd' : 'Niet geremd');

    document.getElementById('statReact').innerText = reactText;
    document.getElementById('statSpeedAtDoor').innerText = Math.round(speedAtHazard) + ' km/u';
    document.getElementById('statImpact').innerText = impactSpeed > 0 ? impactSpeed + ' km/u' : 'Veilig (0 km/u)';

    if (crashType === 'rear_car') {
      box.className = 'result res-rood';
      title.innerText = '💥 AANGEREDEN VAN LINKSACHTER!';
      sub.innerText = 'De inhalende auto linksachter toeterde en remde vol, maar kon je niet meer ontwijken toen je zonder spiegelcheck naar links stuurde.';
      ghostBox.style.display = 'block';
      ghostBox.innerHTML = '<strong>💡 Verkeersles:</strong> Check altijd eerst de koplampen in je linker stuurspiegel voordat je naar links uitwijkt.';
    } else if (crashType === 'oncoming') {
      box.className = 'result res-rood';
      title.innerText = '💥 FRONTALE BOTSING MET TEGENLIGGER!';
      sub.innerText = 'Je week te ver uit naar de linker rijbaan (50 km/u) recht op een tegemoetkomende auto af.';
      ghostBox.style.display = 'block';
      ghostBox.innerHTML = '<strong>💡 Verkeersles:</strong> Blijf bij uitwijken zo dicht mogelijk langs de middenlijn en stuur direct terug naar rechts.';
    } else if (crashType === 'pedestrian') {
      box.className = 'result res-rood';
      title.innerText = '💥 VOETGANGER OP ZEBRAPAD GERAAKT (' + impactSpeed + ' km/u)!';
      sub.innerText = 'De auto\'s op de rijbaan stopten netjes voor het zebrapad, maar jij reed met ' + Math.round(speedAtHazard) + ' km/u door op ' + selectedWeather.toLowerCase() + '.';
      ghostBox.style.display = 'block';
      ghostBox.innerHTML = '<strong>🚸 Voorrang op het zebrapad:</strong> Wanneer auto\'s naast je vertragen bij een zebrapad, moet je altijd direct bijremmen (⬇️) voor overstekende voetgangers.';
    } else if (crashType === 'door') {
      box.className = 'result res-rood';
      title.innerText = '💥 BOTSING TEGEN AUTODEUR (' + impactSpeed + ' km/u)';
      sub.innerText = 'Het portier zwaaide onverwacht open bij ' + Math.round(speedAtHazard) + ' km/u op ' + selectedWeather.toLowerCase() + '.';
      ghostBox.style.display = 'block';
      ghostBox.innerHTML = selectedSpeed > 25
        ? '<strong>⚡ Verschil tussen 38 en 25 km/u:</strong> Bij 38 km/u leg je ruim 10,5 meter per seconde af. Door langs geparkeerde auto\'s even bij te remmen (⬇️) sta je wél op tijd stil.'
        : '<strong>🪖 Verschil van een fietshelm (EN 1078):</strong> Bij een klap tegen een autodeur verlaagt een fietshelm de kans op ernstig hersenletsel met ruim 60%.';
    } else {
      box.className = 'result res-groen';
      title.innerText = hasSwerved ? '✅ VEILIG ONTWEKEN EN DOORGEREDEN!' : '✅ OP TIJD GEREMD EN VEILIG!';
      sub.innerText = 'Uitstekend geanticipeerd en gereageerd op ' + selectedWeather.toLowerCase() + '!';
      ghostBox.style.display = 'none';
    }

    const shareUrl = 'https://helmcheck.nl';
    const shareText = impactSpeed > 0
      ? '🚨 *BrakeZone Verkeerssimulator*\n\nIk reed op een *' + selectedBikeName + '* (' + selectedWeather + '), maar ging onderuit (' + title.innerText + ')!\n\nTest jouw reactie & spiegelcheck:\n' + shareUrl
      : '🚲 *BrakeZone Verkeerssimulator*\n\nIk hield het overzicht in druk stadsverkeer op een *' + selectedBikeName + '* (' + selectedWeather + ')!\n\nTest het zelf:\n' + shareUrl;

    document.getElementById('bzWaShare').href = 'https://whatsapp.com' + '/send?text=' + encodeURIComponent(shareText);

    if (startBtn) {
      startBtn.style.display = 'block';
      startBtn.innerText = '↻ NOG EEN KEER PROBEREN (Of druk op ⬆️)';
    }
    if (leftBtn) leftBtn.style.display = 'none';
    if (brakeBtn) brakeBtn.style.display = 'none';
    if (rightBtn) rightBtn.style.display = 'none';
    box.style.display = 'block';
  }

  function drawSoftCloud(x, y, scale) {
    const grad = ctx.createRadialGradient(x + 15 * scale, y - 4 * scale, 2, x + 15 * scale, y, 38 * scale);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.94)');
    grad.addColorStop(0.6, 'rgba(241, 245, 249, 0.65)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x + 15 * scale, y, 40 * scale, 17 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawCockpit(now) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const rect = canvas.getBoundingClientRect();
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (state === 'driving' && currentSpeed > 15) {
      const vib = (currentSpeed / 38) * (isHoldingBrake ? 1.4 : 0.4);
      ctx.translate((Math.random() - 0.5) * vib, (Math.random() - 0.5) * vib);
    }

    const w = rect.width;
    const h = rect.height;
    const isWet = selectedWeather.includes('Nat');

    // Lucht & Wolken (groter en lager door realistische 1.45m fiets-ooghoogte)
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.45);
    skyGrad.addColorStop(0, isWet ? '#0f172a' : '#0369a1');
    skyGrad.addColorStop(0.6, isWet ? '#334155' : '#38bdf8');
    skyGrad.addColorStop(1, isWet ? '#64748b' : '#e0f2fe');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h * 0.45);

    if (!isWet) {
      drawSoftCloud(w * 0.14, h * 0.14, 1.05);
      drawSoftCloud(w * 0.56, h * 0.11, 1.25);
      drawSoftCloud(w * 0.82, h * 0.18, 0.9);
    }

    // Realistisch 1.45m zadel-ooghoogteperspectief (horizon op 43% van het scherm)
    const horizonY = h * 0.43;
    const centerX = w * 0.38;
    const bottomHalfW = Math.min(w * 0.38, 210);
    const topHalfW = bottomHalfW * 0.085;
    const eyeY = h - 46;
    const maxView = 72;
        /* BrakeZone Cockpit v8.0 – Deel 5/12 */
    // Achtergrond-bosrand aan de horizon
    for (let tx = 0; tx < w; tx += 13) {
      const th = 9 + ((tx * 17) % 12);
      ctx.fillStyle = isWet ? '#062c16' : '#14532d';
      ctx.beginPath();
      ctx.arc(tx + 6.5, horizonY - 1, th, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stadspark links met glooiend grasverloop
    const parkGrad = ctx.createLinearGradient(0, horizonY, centerX - bottomHalfW, h);
    parkGrad.addColorStop(0, isWet ? '#0f3d22' : '#15803d');
    parkGrad.addColorStop(0.55, isWet ? '#14532d' : '#16a34a');
    parkGrad.addColorStop(1, isWet ? '#052e16' : '#22c55e');
    ctx.fillStyle = parkGrad;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(centerX - topHalfW, horizonY);
    ctx.lineTo(centerX - bottomHalfW, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Bereken perspectief van het zebrapad (indien actief)
    let zebraPerspP = -1;
    let zebraScreenY = 0;
    let zebraHalfW = 0;
    if (zebra.active && zebra.dist > -6 && zebra.dist < maxView) {
      const norm = 1 - zebra.dist / maxView;
      zebraPerspP = norm * norm;
      zebraScreenY = horizonY + (eyeY - horizonY) * zebraPerspP;
      zebraHalfW = topHalfW + (bottomHalfW - topHalfW) * zebraPerspP;

      // Parkpad dat door een opening in het hekwerk het park in loopt
      const pathH = 6 + zebraPerspP * 22;
      const fenceEdgeX = centerX - zebraHalfW * 1.04;
      const pathGrad = ctx.createLinearGradient(0, zebraScreenY - pathH, fenceEdgeX, zebraScreenY);
      pathGrad.addColorStop(0, isWet ? '#475569' : '#cbd5e1');
      pathGrad.addColorStop(1, isWet ? '#64748b' : '#e2e8f0');
      ctx.fillStyle = pathGrad;
      ctx.beginPath();
      ctx.moveTo(0, zebraScreenY - pathH * 0.65);
      ctx.lineTo(fenceEdgeX, zebraScreenY - pathH * 0.48);
      ctx.lineTo(fenceEdgeX, zebraScreenY + pathH * 0.48);
      ctx.lineTo(0, zebraScreenY + pathH * 0.85);
      ctx.closePath();
      ctx.fill();
    }

    // Houten parkhekwerk (dwarsliggers met opening bij parkpad)
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    if (zebraPerspP > 0 && zebraPerspP < 1) {
      const gapHalf = 9 + zebraPerspP * 24;
      const topGapY = Math.max(horizonY, zebraScreenY - gapHalf);
      const botGapY = Math.min(h - 22, zebraScreenY + gapHalf);
      const topT = (topGapY - horizonY) / (h - horizonY);
      const botT = (botGapY - horizonY) / (h - horizonY);
      const topGapX = centerX - (topHalfW + (bottomHalfW - topHalfW) * topT) * 1.06;
      const botGapX = centerX - (topHalfW + (bottomHalfW - topHalfW) * botT) * 1.06;

      ctx.moveTo(centerX - topHalfW * 1.06, horizonY - 2);
      ctx.lineTo(topGapX, topGapY - 4);
      ctx.moveTo(botGapX, botGapY - 4);
      ctx.lineTo(centerX - bottomHalfW * 1.06, h - 22);
    } else {
      ctx.moveTo(centerX - topHalfW * 1.06, horizonY - 2);
      ctx.lineTo(centerX - bottomHalfW * 1.06, h - 22);
      ctx.moveTo(centerX - topHalfW * 1.06, horizonY - 5);
      ctx.lineTo(centerX - bottomHalfW * 1.06, h - 36);
    }
    ctx.stroke();

    // 100% stilstaande hekpalen op vaste wereld-coördinaten (glijden nooit meer!)
    for (let i = fencePosts.length - 1; i >= 0; i--) {
      const fp = fencePosts[i];
      if (fp.dist < -4 || fp.dist > maxView) continue;
      if (zebra.active && Math.abs(fp.dist - zebra.dist) < 3.6) continue;
      const norm = 1 - fp.dist / maxView;
      const p = norm * norm;
      const py = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const px = centerX - halfW * 1.06 - (1.8 + p * 3.8);
      const postH = 6 + p * 26;
      ctx.fillStyle = '#451a03';
      ctx.fillRect(px, py - postH, 2.2 + p * 3.8, postH);
    }

    // 50 km/u Rijbaan links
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

    // Rood fietspad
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

    // Parkeerstrook
    ctx.fillStyle = isWet ? '#334155' : '#64748b';
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 0.72, horizonY);
    ctx.lineTo(centerX + topHalfW * 1.18, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 1.18, h);
    ctx.lineTo(centerX + bottomHalfW * 0.72, h);
    ctx.closePath();
    ctx.fill();
        /* BrakeZone Cockpit v8.0 – Deel 6/12 */
    // Doorgetrokken kantlijnen & middenstrepen
    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.lineWidth = 1.8;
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
    }

    // Echt perspectivisch 3D-zebrapad (elk wit vlak als trapezium meegevormd met het verdwijnpunt!)
    if (zebra.active && zebra.dist > -6 && zebra.dist < maxView) {
      const farDist = Math.min(maxView, zebra.dist + 2.6);
      const nearDist = Math.max(-5, zebra.dist - 2.6);
      const normFar = 1 - farDist / maxView;
      const normNear = 1 - nearDist / maxView;
      const pFar = Math.max(0, normFar * normFar);
      const pNear = Math.max(0, normNear * normNear);

      const yFar = horizonY + (eyeY - horizonY) * pFar;
      const yNear = horizonY + (eyeY - horizonY) * pNear;
      const halfWFar = topHalfW + (bottomHalfW - topHalfW) * pFar;
      const halfWNear = topHalfW + (bottomHalfW - topHalfW) * pNear;

      const leftFar = centerX - halfWFar * 1.00;
      const rightFar = centerX + halfWFar * 0.70;
      const leftNear = centerX - halfWNear * 1.00;
      const rightNear = centerX + halfWNear * 0.70;

      const stripes = 9;
      ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.45 + pNear * 0.5) + ')';
      for (let s = 0; s < stripes; s++) {
        const u0 = (s + 0.16) / stripes;
        const u1 = (s + 0.84) / stripes;
        const x0Far = leftFar + (rightFar - leftFar) * u0;
        const x1Far = leftFar + (rightFar - leftFar) * u1;
        const x0Near = leftNear + (rightNear - leftNear) * u0;
        const x1Near = leftNear + (rightNear - leftNear) * u1;

        ctx.beginPath();
        ctx.moveTo(x0Far, yFar);
        ctx.lineTo(x1Far, yFar);
        ctx.lineTo(x1Near, yNear);
        ctx.lineTo(x0Near, yNear);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Verhoogde trottoirband, stoep & voortuintjes rechts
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
        /* BrakeZone Cockpit v8.0 – Deel 7/12 */
    // Sub-pixel gedetailleerde parkbomen links in het stadspark
    for (let i = parkTrees.length - 1; i >= 0; i--) {
      const tr = parkTrees[i];
      if (tr.dist < -5 || tr.dist > maxView) continue;
      const norm = 1 - tr.dist / maxView;
      const p = norm * norm;
      const baseY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const treeX = centerX - halfW * tr.lateral;
      const trunkH = (24 + p * 92) * tr.scale;
      const crownR = (16 + p * 58) * tr.scale;

      // Zachte slagschaduw op het parkgras
      const shGrad = ctx.createRadialGradient(treeX - crownR * 0.32, baseY, 1, treeX - crownR * 0.32, baseY, crownR * 1.15);
      shGrad.addColorStop(0, 'rgba(2, 6, 23, 0.36)');
      shGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = shGrad;
      ctx.beginPath();
      ctx.ellipse(treeX - crownR * 0.32, baseY, crownR * 1.15, 2.5 + p * 7.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Stam met schorsverloop & wortelaanzet
      const trunkW = 2.6 + p * 8.0;
      const barkGrad = ctx.createLinearGradient(treeX - trunkW, baseY, treeX + trunkW, baseY);
      barkGrad.addColorStop(0, '#290f02');
      barkGrad.addColorStop(0.45, '#5c280a');
      barkGrad.addColorStop(0.75, '#451a03');
      barkGrad.addColorStop(1, '#1c0a01');
      ctx.fillStyle = barkGrad;
      ctx.beginPath();
      ctx.moveTo(treeX - trunkW * 0.85, baseY);
      ctx.lineTo(treeX - trunkW * 0.38, baseY - trunkH);
      ctx.lineTo(treeX + trunkW * 0.38, baseY - trunkH);
      ctx.lineTo(treeX + trunkW * 0.85, baseY);
      ctx.closePath();
      ctx.fill();

      // Fijne schorslijnen bij dichtbijzijnde bomen
      if (p > 0.25) {
        ctx.strokeStyle = 'rgba(24, 9, 1, 0.45)';
        ctx.lineWidth = 0.8 + p * 1.1;
        ctx.beginPath();
        ctx.moveTo(treeX - trunkW * 0.15, baseY - trunkH * 0.1);
        ctx.lineTo(treeX - trunkW * 0.08, baseY - trunkH * 0.85);
        ctx.moveTo(treeX + trunkW * 0.18, baseY - trunkH * 0.15);
        ctx.lineTo(treeX + trunkW * 0.10, baseY - trunkH * 0.75);
        ctx.stroke();
      }

      // Hoofdtakken in de kruin
      ctx.strokeStyle = '#3b1704';
      ctx.lineWidth = 1.1 + p * 2.8;
      ctx.beginPath();
      ctx.moveTo(treeX, baseY - trunkH * 0.84);
      ctx.lineTo(treeX - crownR * 0.48, baseY - trunkH - crownR * 0.36);
      ctx.moveTo(treeX, baseY - trunkH * 0.88);
      ctx.lineTo(treeX + crownR * 0.44, baseY - trunkH - crownR * 0.32);
      ctx.stroke();

      // 4-laags bladerdak met diepe schaduw en zonlicht-highlights
      const cy = baseY - trunkH - crownR * 0.44;
      const cDeep = isWet ? '#042613' : '#052e16';
      const cDark = isWet ? '#06371b' : (tr.hueShift ? '#14532d' : '#166534');
      const cMid = isWet ? '#0f5132' : (tr.hueShift ? '#15803d' : '#16a34a');
      const cLight = isWet ? '#198754' : (tr.hueShift ? '#22c55e' : '#4ade80');

      ctx.fillStyle = cDeep;
      ctx.beginPath();
      ctx.arc(treeX, cy + crownR * 0.22, crownR * 0.84, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = cDark;
      ctx.beginPath();
      ctx.arc(treeX - crownR * 0.40, cy + crownR * 0.12, crownR * 0.72, 0, Math.PI * 2);
      ctx.arc(treeX + crownR * 0.42, cy + crownR * 0.10, crownR * 0.68, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = cMid;
      ctx.beginPath();
      ctx.arc(treeX, cy - crownR * 0.04, crownR * 0.86, 0, Math.PI * 2);
      ctx.arc(treeX - crownR * 0.26, cy - crownR * 0.24, crownR * 0.64, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = cLight;
      ctx.beginPath();
      ctx.arc(treeX + crownR * 0.24, cy - crownR * 0.34, crownR * 0.50, 0, Math.PI * 2);
      ctx.arc(treeX - crownR * 0.10, cy - crownR * 0.42, crownR * 0.38, 0, Math.PI * 2);
      ctx.fill();
    }
        /* BrakeZone Cockpit v8.0 – Deel 8/12 */
    // Ultra-gedetailleerde Nederlandse rijtjeshuizen rechts
    for (let i = houses.length - 1; i >= 0; i--) {
      const hs = houses[i];
      if (hs.dist < -6 || hs.dist > maxView) continue;
      const norm = 1 - hs.dist / maxView;
      const p = norm * norm;
      const baseY = horizonY + (eyeY - horizonY) * p;
      const gardenX = centerX + (topHalfW + (bottomHalfW - topHalfW) * p) * 1.56;
      const houseX = gardenX + 10 + p * 38;
      const houseW = 42 + p * 155;
      const houseH = 38 + p * 148;

      // Voortuinheg met diepteschaduw en frisse bovenrand
      const hedgeH = 6.5 + p * 18;
      const hedgeW = 9 + p * 29;
      ctx.fillStyle = '#052e16';
      ctx.fillRect(gardenX + 2, baseY - hedgeH, hedgeW, hedgeH);
      ctx.fillStyle = '#15803d';
      ctx.fillRect(gardenX + 2, baseY - hedgeH, hedgeW * 0.85, hedgeH * 0.9);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(gardenX + 2, baseY - hedgeH, hedgeW, 1.5 + p * 3);

      // Bakstenen gevel met schaduwverloop
      const wallGrad = ctx.createLinearGradient(houseX, baseY - houseH, houseX + houseW, baseY);
      wallGrad.addColorStop(0, hs.main);
      wallGrad.addColorStop(1, hs.shade);
      ctx.fillStyle = wallGrad;
      ctx.fillRect(houseX, baseY - houseH, houseW, houseH);

      // Subtiele baksteen-voeglijnen & regenpijp
      if (p > 0.22) {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
        ctx.lineWidth = 0.7;
        const rowStep = 3.2 + p * 4.8;
        ctx.beginPath();
        for (let wy = baseY - houseH + rowStep; wy < baseY; wy += rowStep) {
          ctx.moveTo(houseX, wy);
          ctx.lineTo(houseX + houseW, wy);
        }
        ctx.stroke();

        // Regenpijp langs de gevelrand
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(houseX + 1.5, baseY - houseH, 1.2 + p * 2.5, houseH);
      }

      // Schoorsteen met loodslab & bovenrand
      if (hs.hasChimney) {
        ctx.fillStyle = hs.shade;
        ctx.fillRect(houseX + houseW * 0.22, baseY - houseH * 1.38, 4.5 + p * 12, 8 + p * 22);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(houseX + houseW * 0.21, baseY - houseH * 1.39, 5.5 + p * 14, 1.5 + p * 2.5);
      }

      // Puntdak met dakpan-rijen & witte dakgoot
      ctx.fillStyle = hs.roof;
      ctx.beginPath();
      ctx.moveTo(houseX - 4 * p, baseY - houseH);
      ctx.lineTo(houseX + houseW * 0.45, baseY - houseH * 1.35);
      ctx.lineTo(houseX + houseW, baseY - houseH);
      ctx.closePath();
      ctx.fill();

      if (p > 0.28) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let r = 0.25; r < 1; r += 0.25) {
          const ry = baseY - houseH - (houseH * 0.35) * r;
          const rxLeft = houseX - 4 * p + (houseW * 0.45 + 4 * p) * r;
          const rxRight = houseX + houseW - (houseW * 0.55) * r;
          ctx.moveTo(rxLeft, ry);
          ctx.lineTo(rxRight, ry);
        }
        ctx.stroke();
      }

      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(houseX - 3.5 * p, baseY - houseH, houseW + 3.5 * p, 1.5 + p * 3.2);

      // Voordeur met bovenlicht & klink
      const doorX = houseX + 5 + p * 12;
      const doorW = 6.5 + p * 18;
      const doorH = houseH * 0.35;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(doorX, baseY - doorH, doorW, doorH);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(doorX + 1, baseY - doorH + 1, doorW - 2, doorH * 0.22);

      // Ramen met witte kozijnen, bovenlicht-roede & diagonale glasreflectie
      const winW = 9.5 + p * 26;
      const winH = 11.5 + p * 34;
      const winPositions = [
        { x: houseX + 6 + p * 14, y: baseY - houseH * 0.84 },
        { x: houseX + 19 + p * 46, y: baseY - houseH * 0.44 }
      ];
      winPositions.forEach(wp => {
        ctx.fillStyle = hs.litWindow ? '#fef08a' : '#1e293b';
        ctx.fillRect(wp.x, wp.y, winW, winH);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
        ctx.beginPath();
        ctx.moveTo(wp.x, wp.y);
        ctx.lineTo(wp.x + winW * 0.65, wp.y);
        ctx.lineTo(wp.x, wp.y + winH * 0.65);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1 + p * 1.5;
        ctx.strokeRect(wp.x, wp.y, winW, winH);
        ctx.beginPath();
        ctx.moveTo(wp.x, wp.y + winH * 0.34);
        ctx.lineTo(wp.x + winW, wp.y + winH * 0.34);
        ctx.stroke();
      });
    }
    /* BrakeZone Cockpit v8.0 – Deel 9/12 */
    // Geparkeerde personenauto's & hoge bestelbussen in vaste vakken
    for (let i = parkedVehicles.length - 1; i >= 0; i--) {
      const car = parkedVehicles[i];
      if (car.dist < -5 || car.dist > maxView) continue;
      if (zebra.active && Math.abs(car.dist - zebra.dist) < 9.5) continue;

      const norm = 1 - car.dist / maxView;
      const p = norm * norm;
      const carBaseY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const bayLeftX = centerX + halfW * 0.74;
      const carW = halfW * (car.isVan ? 0.45 : 0.42);
      // Personenauto: 1.50m (net onder 1.45m+horizon), Bestelbus: 2.05m (steekt hoog boven horizon uit!)
      const carH = car.isVan ? (21 + p * 78) : (14.5 + p * 53);

      // Vaste witte parkeervak-lijn achter dit voertuig
      ctx.fillStyle = 'rgba(255,255,255,' + (0.25 + p * 0.65) + ')';
      ctx.fillRect(centerX + halfW * 0.72, carBaseY + 1, halfW * 0.46, 1.5 + p * 2.5);

      // Zachte slagschaduw onder het voertuig
      const shGrad = ctx.createRadialGradient(bayLeftX + carW * 0.5, carBaseY, 1, bayLeftX + carW * 0.5, carBaseY, carW * 0.68);
      shGrad.addColorStop(0, 'rgba(2, 6, 23, 0.7)');
      shGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = shGrad;
      ctx.fillRect(bayLeftX - 4, carBaseY - 3, carW + 8, 7);

      // Brede achterbanden met profiel
      ctx.fillStyle = '#090d16';
      ctx.beginPath();
      ctx.roundRect(bayLeftX + carW * 0.05, carBaseY - 4.5 - p * 3.5, carW * 0.20, 5.5 + p * 3.5, 2);
      ctx.roundRect(bayLeftX + carW * 0.75, carBaseY - 4.5 - p * 3.5, carW * 0.20, 5.5 + p * 3.5, 2);
      ctx.fill();

      if (car.isVan) {
        // HOGE BESTELBUS (blokkeert zicht op de straat verderop)
        const vanGrad = ctx.createLinearGradient(bayLeftX, carBaseY - carH, bayLeftX + carW, carBaseY);
        vanGrad.addColorStop(0, car.body);
        vanGrad.addColorStop(0.6, car.mid);
        vanGrad.addColorStop(1, car.dark);
        ctx.fillStyle = vanGrad;
        ctx.beginPath();
        ctx.roundRect(bayLeftX, carBaseY - carH, carW, carH * 0.96, 3.5 + p * 5);
        ctx.fill();

        // Verhoogd dakprofiel
        ctx.fillStyle = car.dark;
        ctx.fillRect(bayLeftX + carW * 0.08, carBaseY - carH + 1, carW * 0.84, 2 + p * 4);

        // Dubbele achterdeuren met middenspleet & scharnieren
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
        ctx.lineWidth = 1 + p * 1.4;
        ctx.beginPath();
        ctx.moveTo(bayLeftX + carW * 0.5, carBaseY - carH * 0.92);
        ctx.lineTo(bayLeftX + carW * 0.5, carBaseY - carH * 0.14);
        ctx.stroke();

        // Twee getinte achterruiten hoog in de deuren
        ctx.fillStyle = '#090d16';
        ctx.beginPath();
        ctx.roundRect(bayLeftX + carW * 0.11, carBaseY - carH * 0.87, carW * 0.35, carH * 0.27, 2);
        ctx.roundRect(bayLeftX + carW * 0.54, carBaseY - carH * 0.87, carW * 0.35, carH * 0.27, 2);
        ctx.fill();

        // Hoog geplaatst derde remlicht
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(bayLeftX + carW * 0.42, carBaseY - carH * 0.95, carW * 0.16, 1.5 + p * 2.5);

        // Grote bus-buitenspiegel op arm
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(bayLeftX - carW * 0.12, carBaseY - carH * 0.62, carW * 0.12, carH * 0.14);
      } else {
        // PERSONENAUTO
        const bodyGrad = ctx.createLinearGradient(bayLeftX, carBaseY - carH * 0.6, bayLeftX + carW, carBaseY);
        bodyGrad.addColorStop(0, car.body);
        bodyGrad.addColorStop(0.55, car.mid);
        bodyGrad.addColorStop(1, car.dark);
        ctx.fillStyle = bodyGrad;
        ctx.beginPath();
        ctx.roundRect(bayLeftX, carBaseY - carH * 0.58, carW, carH * 0.54, 3 + p * 5);
        ctx.fill();

        const roofGrad = ctx.createLinearGradient(bayLeftX, carBaseY - carH, bayLeftX, carBaseY - carH * 0.54);
        roofGrad.addColorStop(0, car.body);
        roofGrad.addColorStop(1, car.mid);
        ctx.fillStyle = roofGrad;
        ctx.beginPath();
        ctx.roundRect(bayLeftX + carW * 0.11, carBaseY - carH, carW * 0.78, carH * 0.46, 4 + p * 6);
        ctx.fill();

        ctx.fillStyle = '#090d16';
        ctx.beginPath();
        ctx.roundRect(bayLeftX + carW * 0.17, carBaseY - carH * 0.92, carW * 0.66, carH * 0.34, 2.5 + p * 3);
        ctx.fill();

        ctx.fillStyle = 'rgba(186, 230, 253, 0.22)';
        ctx.beginPath();
        ctx.moveTo(bayLeftX + carW * 0.19, carBaseY - carH * 0.90);
        ctx.lineTo(bayLeftX + carW * 0.55, carBaseY - carH * 0.90);
        ctx.lineTo(bayLeftX + carW * 0.28, carBaseY - carH * 0.60);
        ctx.lineTo(bayLeftX + carW * 0.19, carBaseY - carH * 0.60);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = car.mid;
        ctx.beginPath();
        ctx.roundRect(bayLeftX - carW * 0.09, carBaseY - carH * 0.63, carW * 0.09, carH * 0.11, 2);
        ctx.fill();
      }

      // Bumper & Nederlandse gele kentekenplaat met blauw NL-vlak
      ctx.fillStyle = car.trim;
      ctx.fillRect(bayLeftX + carW * 0.03, carBaseY - carH * 0.14, carW * 0.94, carH * 0.10);
      const plateX = bayLeftX + carW * 0.35;
      const plateY = carBaseY - carH * 0.26;
      const plateW = carW * 0.30;
      const plateH = carH * 0.085;
      ctx.fillStyle = '#facc15';
      ctx.fillRect(plateX, plateY, plateW, plateH);
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(plateX, plateY, plateW * 0.16, plateH);

      // LED Achterlichten
      ctx.fillStyle = car.hintActive ? '#ff1e1e' : '#991b1b';
      ctx.beginPath();
      ctx.roundRect(bayLeftX + carW * 0.05, carBaseY - carH * 0.46, carW * 0.20, carH * 0.12, 2);
      ctx.roundRect(bayLeftX + carW * 0.75, carBaseY - carH * 0.46, carW * 0.20, carH * 0.12, 2);
      ctx.fill();

      // Openzwaaiend portier + bestuurder
      if (i === targetCarIndex && doorOpenAngle > 0.02) {
        const swingW = carW * 0.52 * doorOpenAngle;
        const doorBottomY = carBaseY - carH * 0.14;
        const doorTopY = carBaseY - carH * 0.82;
        const doorH = doorBottomY - doorTopY;

        if (doorOpenAngle > 0.32) {
          ctx.fillStyle = '#1e293b';
          ctx.beginPath();
          ctx.arc(bayLeftX - swingW * 0.34, doorTopY + doorH * 0.28, 3 + p * 8.5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = car.mid;
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(bayLeftX, doorBottomY);
        ctx.lineTo(bayLeftX - swingW, doorBottomY + p * 4);
        ctx.lineTo(bayLeftX - swingW, doorTopY + p * 3);
        ctx.lineTo(bayLeftX, doorTopY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(186, 230, 253, 0.35)';
        ctx.fillRect(bayLeftX - swingW * 0.85, doorTopY + doorH * 0.1, swingW * 0.7, doorH * 0.35);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(bayLeftX - swingW, doorBottomY - doorH * 0.35, 2.5 + p * 2.2, doorH * 0.25);
      }
    }
    /* BrakeZone Cockpit v8.0 – Deel 10/12 */
    // Overstekende voetganger op het zebrapad
    if (zebra.active && zebra.hasPedestrian && zebra.dist > -6 && zebra.dist < maxView) {
      const norm = 1 - zebra.dist / maxView;
      const p = norm * norm;
      const zY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const pedScreenX = centerX + halfW * zebra.pedX;
      const pedH = 16 + p * 48;
      const stride = Math.sin(zebra.pedWalkPhase) * (2.2 + p * 6.8);

      // Slagschaduw
      ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
      ctx.beginPath();
      ctx.ellipse(pedScreenX, zY, 3 + p * 7.5, 1.5 + p * 2.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Benen met schoenen
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2 + p * 3.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pedScreenX, zY - pedH * 0.42);
      ctx.lineTo(pedScreenX - stride, zY);
      ctx.moveTo(pedScreenX, zY - pedH * 0.42);
      ctx.lineTo(pedScreenX + stride, zY);
      ctx.stroke();

      // Rugzak & jas
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(pedScreenX + (1.5 + p * 3.5), zY - pedH * 0.74, 2.5 + p * 5, pedH * 0.30, 2);
      ctx.fill();

      ctx.fillStyle = zebra.pedColor;
      ctx.beginPath();
      ctx.roundRect(pedScreenX - (2.8 + p * 6.5), zY - pedH * 0.78, 5.6 + p * 13, pedH * 0.4, 2.5 + p * 3.5);
      ctx.fill();

      // Hoofd & haar
      ctx.fillStyle = '#fed7aa';
      ctx.beginPath();
      ctx.arc(pedScreenX, zY - pedH * 0.89, 2.4 + p * 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#451a03';
      ctx.beginPath();
      ctx.arc(pedScreenX + (0.6 + p * 1.4), zY - pedH * 0.91, 2.2 + p * 4.8, -0.5, Math.PI * 1.1);
      ctx.fill();
    }

    // Tegenliggers op de linker 50 km/u rijbaan
    oncomingCars.forEach(oc => {
      if (oc.dist > -12 && oc.dist < maxView) {
        const norm = 1 - oc.dist / maxView;
        const p = Math.max(0, norm * norm);
        const ocY = horizonY + (eyeY - horizonY) * p;
        const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
        const ocW = halfW * 0.46;
        const ocH = 15 + p * 54;
        const ocX = centerX - halfW * 0.92;

        ctx.fillStyle = 'rgba(2, 6, 23, 0.5)';
        ctx.fillRect(ocX - 2, ocY - 2, ocW + 4, 4.5);

        const ocGrad = ctx.createLinearGradient(ocX, ocY - ocH, ocX + ocW, ocY);
        ocGrad.addColorStop(0, oc.body);
        ocGrad.addColorStop(1, oc.dark);
        ctx.fillStyle = ocGrad;
        ctx.beginPath();
        ctx.roundRect(ocX, ocY - ocH * 0.58, ocW, ocH * 0.54, 3 + p * 5);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(ocX + ocW * 0.12, ocY - ocH, ocW * 0.76, ocH * 0.46, 3 + p * 5);
        ctx.fill();

        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.roundRect(ocX + ocW * 0.17, ocY - ocH * 0.91, ocW * 0.66, ocH * 0.33, 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.fillRect(ocX + ocW * 0.2, ocY - ocH * 0.88, ocW * 0.28, ocH * 0.26);

        ctx.fillStyle = '#090d16';
        ctx.fillRect(ocX + ocW * 0.32, ocY - ocH * 0.32, ocW * 0.36, ocH * 0.16);

        const lx1 = ocX + ocW * 0.2;
        const lx2 = ocX + ocW * 0.8;
        const ly = ocY - ocH * 0.28;
        const glowR = 5 + p * 14;
        const beamGrad = ctx.createRadialGradient(lx1, ly, 1, lx1, ly, glowR);
        beamGrad.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
        beamGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.arc(lx1, ly, glowR, 0, Math.PI * 2);
        ctx.arc(lx2, ly, glowR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(lx1, ly, 1.8 + p * 3.8, 0, Math.PI * 2);
        ctx.arc(lx2, ly, 1.8 + p * 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // Inhalende auto's vanuit linksachter
    rearCars.forEach(rc => {
      if (rc.dist <= 2 && rc.dist > -maxView) {
        const fwdDist = -rc.dist;
        const norm = 1 - fwdDist / maxView;
        const p = Math.max(0, Math.min(1.15, norm * norm));
        const rcY = horizonY + (eyeY - horizonY) * p;
        const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
        const rcW = halfW * 0.44;
        const rcH = 15 + p * 54;
        const rcX = centerX - halfW * 0.32;

        const rcGrad = ctx.createLinearGradient(rcX, rcY - rcH, rcX + rcW, rcY);
        rcGrad.addColorStop(0, rc.body);
        rcGrad.addColorStop(1, rc.dark);
        ctx.fillStyle = rcGrad;
        ctx.beginPath();
        ctx.roundRect(rcX, rcY - rcH * 0.58, rcW, rcH * 0.54, 3 + p * 5);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(rcX + rcW * 0.12, rcY - rcH, rcW * 0.76, rcH * 0.46, 3 + p * 5);
        ctx.fill();

        ctx.fillStyle = '#090d16';
        ctx.beginPath();
        ctx.roundRect(rcX + rcW * 0.17, rcY - rcH * 0.91, rcW * 0.66, rcH * 0.33, 2);
        ctx.fill();

        ctx.fillStyle = '#facc15';
        ctx.fillRect(rcX + rcW * 0.36, rcY - rcH * 0.28, rcW * 0.28, rcH * 0.09);

        ctx.fillStyle = rc.braking ? '#ff1e1e' : '#991b1b';
        ctx.fillRect(rcX + rcW * 0.07, rcY - rcH * 0.46, rcW * 0.21, rcH * 0.13);
        ctx.fillRect(rcX + rcW * 0.72, rcY - rcH * 0.46, rcW * 0.21, rcH * 0.13);
      }
    });

    if (isWet) {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.4)';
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

    /* BrakeZone Cockpit v8.0 – Deel 11/12 */
    // First-Person Fatbike Stuur & Cockpit
    const steerShift = playerLaneOffset * (bottomHalfW * 0.72);
    const barCenterX = centerX + bottomHalfW * 0.47 + steerShift;
    const barY = h - 40 + (isHoldingBrake ? 6 : 0);

    // Remkabels
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 75, barY + 6);
    ctx.quadraticCurveTo(barCenterX - 30, barY + 38, barCenterX, barY + 45);
    ctx.moveTo(barCenterX + 75, barY + 6);
    ctx.quadraticCurveTo(barCenterX + 30, barY + 38, barCenterX, barY + 45);
    ctx.stroke();

    // Stuurbuis
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(barCenterX - 98, barY + 12);
    ctx.quadraticCurveTo(barCenterX, barY - 12, barCenterX + 98, barY + 12);
    ctx.stroke();

    // Fietsbel rechts naast display
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(barCenterX + 52, barY - 6, 7, Math.PI, 0);
    ctx.fill();

    // Handvatten
    ctx.strokeStyle = selectedSpeed > 30 ? '#dc2626' : '#0284c7';
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 106, barY + 14);
    ctx.lineTo(barCenterX - 68, barY + 5);
    ctx.moveTo(barCenterX + 68, barY + 5);
    ctx.lineTo(barCenterX + 106, barY + 14);
    ctx.stroke();

    // Schijfremhendels
    const pull = isHoldingBrake ? 7 : 0;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 66, barY + 2);
    ctx.lineTo(barCenterX - 96, barY + 4 + pull);
    ctx.moveTo(barCenterX + 66, barY + 2);
    ctx.lineTo(barCenterX + 96, barY + 4 + pull);
    ctx.stroke();

    // E-bike LCD Display met snelheid & remdrukbalk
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
      ctx.fillStyle = currentBrakeRatio > 0.75 ? '#ef4444' : '#f59e0b';
      ctx.fillRect(barCenterX - 32, barY - 11, 64 * Math.min(1, currentBrakeRatio), 5);
    }

    // Grafische achteruitkijkspiegel links op het stuur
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

    let closestRear = null;
    rearCars.forEach(rc => {
      if (rc.dist > 0 && rc.dist < 28 && (!closestRear || rc.dist < closestRear.dist)) {
        closestRear = rc;
      }
    });

    if (closestRear) {
      const mNorm = 1 - closestRear.dist / 28;
      const mp = mNorm * mNorm;
      const rcW = 10 + mp * 36;
      const rcH = 8 + mp * 22;
      const rcX = mirX + mirW * 0.5 - rcW * 0.5;
      const rcY = mirY + 14 + mp * 18;

      ctx.fillStyle = closestRear.body;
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
      ctx.fillText('Check je spiegel links & let op de straat', w * 0.5, h * 0.38);
      ctx.fillText('Zebrapad naar het park & autoportieren rechts!', w * 0.5, h * 0.38 + 22);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('Sleep met je vinger over dit scherm', w * 0.5, h * 0.38 + 50);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '12px sans-serif';
      ctx.fillText('of gebruik pijltjestoetsen (⬆️ ⬇️ ⬅️ ➡️)', w * 0.5, h * 0.38 + 70);
    }

    ctx.restore();
  }
    /* BrakeZone Cockpit v8.0 – Deel 12/12 (Slot) */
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
        const biteBoost = currentSpeed < 16 ? 1.25 : 1.0;
        const rampUp = Math.min(1.15, 0.75 + brakeHoldDuration * 2.5);
        currentBrakeRatio = rampUp;
        const weightFactor = selectedSpeed > 30 ? 0.90 : 1.0;
        const decelMs2 = selectedDecel * weightFactor * rampUp * biteBoost;
        currentSpeed = Math.max(0, currentSpeed - decelMs2 * 3.6 * dt);
      } else {
        const isHeavyFatbike = selectedBikeName.toLowerCase().includes('fatbike');
        let accelRate = currentSpeed < 8 ? (isHeavyFatbike ? 7.0 : 9.0) : (isHoldingGas ? 14.5 : 10.5);
        if (currentSpeed < selectedSpeed) {
          currentSpeed = Math.min(selectedSpeed, currentSpeed + accelRate * dt);
        }
      }

      const vMs = currentSpeed / 3.6;
      roadScroll = (roadScroll + vMs * dt * 1.2) % 14;

      parkedVehicles.forEach((c, idx) => {
        c.dist -= vMs * dt;
        if (c.dist < -8 && idx !== targetCarIndex) {
          let maxD = 0;
          parkedVehicles.forEach(other => { if (other.dist > maxD) maxD = other.dist; });
          const nextSpec = createVehicleSpec(idx);
          c.dist = Math.max(125, maxD + 11.5);
          c.isVan = nextSpec.isVan;
          c.body = nextSpec.body;
          c.mid = nextSpec.mid;
          c.dark = nextSpec.dark;
          c.trim = nextSpec.trim;
          c.hintActive = false;
        }
      });

      houses.forEach(hs => {
        hs.dist -= vMs * dt;
        if (hs.dist < -8) hs.dist += 140;
      });

      parkTrees.forEach(tr => {
        tr.dist -= vMs * dt;
        if (tr.dist < -8) tr.dist += 135;
      });

      fencePosts.forEach(fp => {
        fp.dist -= vMs * dt;
        if (fp.dist < -6) fp.dist += 144;
      });

      const elapsed = now - stateStartTime;

      // Stap 1: Zebrapad activeren (55% kans op overstekende voetganger, 45% leeg zebrapad)
      if (!zebra.active && !zebraCompleted && elapsed >= zebraTriggerTime) {
        zebra.active = true;
        zebra.dist = 42;
        zebra.hasPedestrian = Math.random() < 0.55;
        zebra.pedX = 1.32;
        zebra.crossed = false;
      }

      // Zebrapad & voetganger updaten (rit loopt altijd door na het zebrapad!)
      if (zebra.active) {
        zebra.dist -= vMs * dt;
        if (zebra.hasPedestrian && zebra.dist < 40 && !zebra.crossed) {
          zebra.pedWalkPhase += 9 * dt;
          zebra.pedX -= 0.42 * dt;
          if (zebra.pedX < -1.18) zebra.crossed = true;
        }

        // Botsing met overstekende voetganger
        if (zebra.hasPedestrian && !zebra.crossed) {
          const playerCycleX = 0.47 + playerLaneOffset * 0.72;
          const pedOnPlayerPath = Math.abs(zebra.pedX - playerCycleX) < 0.34;
          if (zebra.dist <= 1.3 && zebra.dist >= -1.1 && pedOnPlayerPath && currentSpeed > 2.5) {
            crashType = 'pedestrian';
            speedAtHazard = currentSpeed;
            impactSpeed = Math.round(currentSpeed);
            currentSpeed = 0;
            state = 'finished';
            showResults();
          }
        }

        if (zebra.dist < -8) {
          zebra.active = false;
          zebraCompleted = true;
        }
      }

      // Stap 2: Na het zebrapad gaat verderop het autoportier open (alleen bij een personenauto)
      if (!doorTriggered && elapsed >= doorMinTime && (!zebra.active || zebra.dist < -2)) {
        if (!hasSwerved && playerLaneOffset > -0.15) {
          let candidate = -1;
          parkedVehicles.forEach((c, idx) => {
            if (!c.isVan && c.dist >= 9.5 && c.dist <= 13.5) candidate = idx;
          });
          if (candidate !== -1) {
            targetCarIndex = candidate;
            parkedVehicles[targetCarIndex].hintActive = true;
            doorTriggered = true;
            hazardOpenedTime = now;
            speedAtHazard = currentSpeed;
          }
        }
      }

      // Tegenliggers: stoppen netjes vóór het zebrapad als voetganger oversteekt
      oncomingCars.forEach(oc => {
        const distBeforeZebra = oc.dist - zebra.dist;
        if (zebra.active && zebra.hasPedestrian && !zebra.crossed && distBeforeZebra > 1.5 && distBeforeZebra < 26) {
          oc.braking = true;
          oc.speedMs = Math.max(0, oc.speedMs - 11.5 * dt);
        } else {
          oc.braking = false;
          oc.speedMs += (13.8 - oc.speedMs) * 2.5 * dt;
        }
        oc.dist -= (oc.speedMs + vMs) * dt;
        if (oc.dist < -12) oc.dist = 95 + Math.random() * 35;
      });

      // Inhalende auto's: stoppen vóór zebrapad & remmen/toeteren bij uitwijkende fietser
      rearCars.forEach(rc => {
        const carPosFromPlayer = -rc.dist;
        const distBeforeZebra = zebra.dist - carPosFromPlayer;
        if (zebra.active && zebra.hasPedestrian && !zebra.crossed && distBeforeZebra > 1.5 && distBeforeZebra < 26) {
          rc.braking = true;
          rc.speedMs = Math.max(0, rc.speedMs - 11.5 * dt);
        } else if (hasSwerved && rc.dist > 0 && rc.dist < 15) {
          rc.braking = true;
          rc.speedMs = Math.max(vMs + 0.5, rc.speedMs - 9.5 * dt);
          if (!rc.honked) {
            rc.honked = true;
            playCarHorn();
          }
        } else {
          rc.braking = false;
          rc.speedMs += (13.8 - rc.speedMs) * 2.5 * dt;
        }
        rc.dist -= (rc.speedMs - vMs) * dt;
        if (rc.dist < -65) {
          rc.dist = 24 + Math.random() * 20;
          rc.honked = false;
        }
      });

      // Botsing met tegenligger of inhalende auto
      oncomingCars.forEach(oc => {
        if (state === 'driving' && playerLaneOffset < -0.85 && oc.dist <= 1.8 && oc.dist >= -1.8) {
          crashType = 'oncoming';
          impactSpeed = Math.round(currentSpeed + oc.speedMs * 3.6);
          currentSpeed = 0;
          state = 'finished';
          showResults();
        }
      });

      rearCars.forEach(rc => {
        if (state === 'driving' && hasSwerved && playerLaneOffset < -0.25 && rc.dist <= 2.2 && rc.dist >= -2.6) {
          crashType = 'rear_car';
          impactSpeed = Math.max(Math.round(currentSpeed), Math.round(rc.speedMs * 3.6));
          currentSpeed = 0;
          state = 'finished';
          showResults();
        }
      });

      // Afhandeling openslaand autoportier (eindpunt van de rit)
      if (doorTriggered && state === 'driving' && targetCarIndex !== -1) {
        doorOpenAngle = Math.min(1, doorOpenAngle + 7.5 * dt);
        const targetCar = parkedVehicles[targetCarIndex];

        if (!hasSwerved && targetCar.dist <= 1.3 && targetCar.dist >= -1.2 && currentSpeed > 2.5) {
          crashType = 'door';
          impactSpeed = Math.round(currentSpeed);
          currentSpeed = 0;
          state = 'finished';
          showResults();
        } else if (targetCar.dist < -2.0 || (isHoldingBrake && currentSpeed <= 0.4 && targetCar.dist > 1.3)) {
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
