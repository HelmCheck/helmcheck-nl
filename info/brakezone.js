/* BrakeZone Cockpit v10.0 – 3D Perspectief & Micro-Detail Engine (Deel 1/20) */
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

  // Fysieke 3D-constanten: ooghoogte fietser = 1.45 meter
  const EYE_HEIGHT_M = 1.45;
  const MAX_VIEW_M = 78;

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

  let roadDashes = [];
  let drainGrates = [];
  let parkedVehicles = [];
  let houses = [];
  let parkTrees = [];
  let fencePosts = [];
  let clouds = [];
  let raindrops = [];
  let targetCarIndex = -1;
  let doorOpenAngle = 0;

  let zebra = {
    active: false,
    dist: 150,
    hasPedestrian: false,
    pedX: 1.32,
    pedWalkPhase: 0,
    pedColor: '#0284c7',
    crossed: false
  };

  let rearCars = [];
  let oncomingCars = [];

  let lastFrameTime = 0;
  let crashType = '';
  let impactSpeed = 0;
  let hornVisualTimer = 0;

  // Centrale 3D-perspectiefprojectie: berekent scherm-Y, weghalfbreedte & schaal per meter afstand
  function projectZ(distM, horizonY, eyeY, topHalfW, bottomHalfW) {
    const clamped = Math.max(-5.5, Math.min(MAX_VIEW_M, distM));
    const norm = 1 - clamped / MAX_VIEW_M;
    const p = norm * norm;
    const y = horizonY + (eyeY - horizonY) * p;
    const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
    // Hoogte op het scherm voor een object van 1.45m (exact gelijk aan ooghoogte -> raakt horizonY)
    const eyeSpanY = y - horizonY;
    return { p: p, y: y, halfW: halfW, eyeSpanY: eyeSpanY };
  }
  /* BrakeZone Cockpit v10.0 – Deel 2/20 */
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

  function initClouds() {
    clouds = [
      { x: 0.12, y: 0.12, scale: 1.05, drift: 0.0035 },
      { x: 0.44, y: 0.08, scale: 1.25, drift: 0.0025 },
      { x: 0.78, y: 0.15, scale: 0.92, drift: 0.0042 },
      { x: 1.05, y: 0.10, scale: 1.10, drift: 0.0030 }
    ];
  }

  function createVehicleSpec(index) {
    // Realistische 1 op 60 kans op bestelbus (en 1 vaste bus verderop in de straat voor zichtblokkade-effect)
    const isVan = (Math.random() < (1 / 60)) || (index === 6);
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
      heightM: isVan ? 2.15 : 1.52,
      body: pal.body,
      mid: pal.mid,
      dark: pal.dark,
      trim: pal.trim,
      hintActive: false
    };
  }
    /* BrakeZone Cockpit v10.0 – Deel 3/20 */
  function createHouseSpec(index) {
    const brickPalette = [
      { main: '#9a3412', shade: '#7c2d12', roof: '#1e293b' },
      { main: '#7c2d12', shade: '#581c0c', roof: '#0f172a' },
      { main: '#b45309', shade: '#92400e', roof: '#334155' },
      { main: '#881337', shade: '#4c0519', roof: '#1e293b' },
      { main: '#78350f', shade: '#451a03', roof: '#090d16' }
    ];
    const bp = brickPalette[index % brickPalette.length];
    return {
      dist: 6 + index * 10.5,
      main: bp.main,
      shade: bp.shade,
      roof: bp.roof,
      roofStyle: index % 3, // 0 = puntdak, 1 = tuitgevel/trapgevel-accent, 2 = mansarde/schilddak
      hasDormer: index % 2 === 0, // dakkapel bovenin
      hasExtension: index % 3 === 1, // stenen uitbouw/erker beneden
      hasChimney: index % 4 === 0,
      litWindow: index % 2 === 1,
      curtainColor: index % 2 === 0 ? '#e2e8f0' : '#cbd5e1',
      gardenStyle: index % 3 // 0 = buxusheg + bloemperk, 1 = houten tuinhekje + pad, 2 = siergras + struiken
    };
  }

  function initWorld() {
    roadDashes = [];
    drainGrates = [];
    parkedVehicles = [];
    houses = [];
    parkTrees = [];
    fencePosts = [];
    targetCarIndex = -1;
    doorOpenAngle = 0;

    // Wegdek-middenstrepen op vaste meter-afstanden (lopen 1-op-1 synchroon met echte rijsnelheid!)
    for (let i = 0; i < 24; i++) {
      roadDashes.push({ dist: i * 6.5 });
    }

    // Putdeksels (straatkolken) langs de rechter stoeprand
    for (let i = 0; i < 12; i++) {
      drainGrates.push({ dist: 5 + i * 13 });
    }

    for (let i = 0; i < 14; i++) {
      parkedVehicles.push(createVehicleSpec(i));
      houses.push(createHouseSpec(i));
    }

    // Vaste wereld-coördinaten voor de hekpalen langs het park
    for (let i = 0; i < 40; i++) {
      fencePosts.push({ dist: 1 + i * 3.8 });
    }

    for (let i = 0; i < 20; i++) {
      parkTrees.push({
        dist: 4 + i * 7.2,
        lateral: 1.26 + (i % 3) * 0.44 + Math.random() * 0.22,
        scale: 0.85 + (i % 4) * 0.14,
        hueShift: i % 2 === 0
      });
    }

    // Drukker verkeer: 3 inhalende auto's achter elkaar & 3 tegenliggers op eigen rijstrook
    rearCars = [
      { dist: 15, speedMs: 13.8, honked: false, braking: false, body: '#dc2626', mid: '#b91c1c', dark: '#7f1d1d' },
      { dist: 40, speedMs: 13.8, honked: false, braking: false, body: '#1d4ed8', mid: '#1e40af', dark: '#1e3a8a' },
      { dist: 66, speedMs: 13.8, honked: false, braking: false, body: '#334155', mid: '#1e293b', dark: '#0f172a' }
    ];

    oncomingCars = [
      { dist: 48, speedMs: 13.8, braking: false, body: '#1e293b', mid: '#0f172a', dark: '#090d16' },
      { dist: 90, speedMs: 13.8, braking: false, body: '#475569', mid: '#334155', dark: '#1e293b' },
      { dist: 134, speedMs: 13.8, braking: false, body: '#0f172a', mid: '#090d16', dark: '#020617' }
    ];

    zebraCompleted = false;
    doorTriggered = false;
    zebra = {
      active: false,
      dist: 150,
      hasPedestrian: false,
      pedX: 1.32,
      pedWalkPhase: 0,
      pedColor: '#0284c7',
      crossed: false
    };

    initClouds();
    initRain();
  }
    /* BrakeZone Cockpit v10.0 – Deel 4/20 */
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
    doorMinTime = 8200 + Math.random() * 3500;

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
    /* BrakeZone Cockpit v10.0 – Deel 5/20 */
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
    /* BrakeZone Cockpit v10.0 – Deel 6/20 */
  function drawSoftCloud(x, y, scale) {
    const grad = ctx.createRadialGradient(x, y - 3 * scale, 2, x, y, 42 * scale);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.94)');
    grad.addColorStop(0.55, 'rgba(241, 245, 249, 0.65)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, y, 44 * scale, 16 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    const grad2 = ctx.createRadialGradient(x + 18 * scale, y + 3 * scale, 2, x + 18 * scale, y + 3 * scale, 30 * scale);
    grad2.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    grad2.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad2;
    ctx.beginPath();
    ctx.ellipse(x + 18 * scale, y + 3 * scale, 32 * scale, 12 * scale, 0, 0, Math.PI * 2);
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
      const vib = (currentSpeed / 38) * (isHoldingBrake ? 1.3 : 0.35);
      ctx.translate((Math.random() - 0.5) * vib, (Math.random() - 0.5) * vib);
    }

    const w = rect.width;
    const h = rect.height;
    const isWet = selectedWeather.includes('Nat');

    // Lucht & Wolken met trage lucht-parallax
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.45);
    skyGrad.addColorStop(0, isWet ? '#0f172a' : '#0369a1');
    skyGrad.addColorStop(0.58, isWet ? '#334155' : '#38bdf8');
    skyGrad.addColorStop(1, isWet ? '#64748b' : '#e0f2fe');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h * 0.45);

    if (!isWet) {
      clouds.forEach(cl => {
        drawSoftCloud(cl.x * w, cl.y * h, cl.scale);
      });
    }

    // Realistisch 1.45m zadel-ooghoogteperspectief
    const horizonY = h * 0.43;
    const centerX = w * 0.38;
    const bottomHalfW = Math.min(w * 0.38, 210);
    const topHalfW = bottomHalfW * 0.085;
    const eyeY = h - 46;

    // Achtergrond-bosrand aan de horizon
    for (let tx = 0; tx < w; tx += 12) {
      const th = 8 + ((tx * 17) % 12);
      ctx.fillStyle = isWet ? '#062c16' : '#14532d';
      ctx.beginPath();
      ctx.arc(tx + 6, horizonY - 1, th, 0, Math.PI * 2);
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

    // Klinker-parkpad dat 1-op-1 aansluit op het perspectivische 3D-zebrapad
    if (zebra.active && zebra.dist > -6 && zebra.dist < MAX_VIEW_M) {
      const zFar = projectZ(zebra.dist + 2.6, horizonY, eyeY, topHalfW, bottomHalfW);
      const zNear = projectZ(zebra.dist - 2.6, horizonY, eyeY, topHalfW, bottomHalfW);
      const leftRoadFar = centerX - zFar.halfW * 1.00;
      const leftRoadNear = centerX - zNear.halfW * 1.00;

      const pathGrad = ctx.createLinearGradient(0, zFar.y, leftRoadNear, zNear.y);
      pathGrad.addColorStop(0, isWet ? '#475569' : '#94a3b8');
      pathGrad.addColorStop(1, isWet ? '#64748b' : '#cbd5e1');
      ctx.fillStyle = pathGrad;
      ctx.beginPath();
      ctx.moveTo(0, zFar.y - 2);
      ctx.lineTo(leftRoadFar, zFar.y);
      ctx.lineTo(leftRoadNear, zNear.y);
      ctx.lineTo(0, zNear.y + 4);
      ctx.closePath();
      ctx.fill();
    }
        /* BrakeZone Cockpit v10.0 – Deel 7/20 */
    // Houten parkhekwerk: palen op vaste meters + dwarsbalken exact tussen de paaltoppen gespannen
    const sortedPosts = fencePosts
      .filter(fp => fp.dist > -5 && fp.dist < MAX_VIEW_M)
      .sort((a, b) => b.dist - a.dist);

    let prevPost = null;
    for (let i = 0; i < sortedPosts.length; i++) {
      const fp = sortedPosts[i];
      const inPadGap = zebra.active && Math.abs(fp.dist - zebra.dist) < 3.4;
      if (inPadGap) {
        prevPost = null;
        continue;
      }
      const pr = projectZ(fp.dist, horizonY, eyeY, topHalfW, bottomHalfW);
      const px = centerX - pr.halfW * 1.05 - (1.5 + pr.p * 3.5);
      const postH = 6 + pr.p * 26;
      const postW = 2.2 + pr.p * 3.8;

      // Teken bovenste en onderste dwarsbalk exact vanaf de vorige paal naar deze paal
      if (prevPost !== null && Math.abs(prevPost.dist - fp.dist) < 5.0) {
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.4 + pr.p * 2.6;
        ctx.beginPath();
        ctx.moveTo(prevPost.x + prevPost.w * 0.5, prevPost.y - prevPost.h * 0.82);
        ctx.lineTo(px + postW * 0.5, pr.y - postH * 0.82);
        ctx.moveTo(prevPost.x + prevPost.w * 0.5, prevPost.y - prevPost.h * 0.42);
        ctx.lineTo(px + postW * 0.5, pr.y - postH * 0.42);
        ctx.stroke();
      }

      // Verticale houten paal met schaduwzijde en afgeschuinde kop
      ctx.fillStyle = '#451a03';
      ctx.fillRect(px, pr.y - postH, postW, postH);
      ctx.fillStyle = '#78350f';
      ctx.fillRect(px, pr.y - postH, postW * 0.55, postH);

      prevPost = { dist: fp.dist, x: px, y: pr.y, w: postW, h: postH };
    }

    // Blauw verkeersbord L2 (Voetgangersoversteekplaats) op rood-witte paal bij het zebrapad
    if (zebra.active && zebra.dist > -4 && zebra.dist < MAX_VIEW_M) {
      const zp = projectZ(zebra.dist + 2.8, horizonY, eyeY, topHalfW, bottomHalfW);
      const signX = centerX - zp.halfW * 1.08;
      const poleH = 26 + zp.p * 82;
      const signSize = 8 + zp.p * 22;

      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(signX - (1 + zp.p * 2), zp.y - poleH, 2 + zp.p * 4, poleH);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(signX - (1 + zp.p * 2), zp.y - poleH * 0.55, 2 + zp.p * 4, poleH * 0.14);

      ctx.fillStyle = '#0284c7';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1 + zp.p * 1.5;
      ctx.beginPath();
      ctx.roundRect(signX - signSize * 0.5, zp.y - poleH - signSize, signSize, signSize, 2);
      ctx.fill();
      ctx.stroke();

      // Witte driehoek op het bord
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(signX, zp.y - poleH - signSize * 0.82);
      ctx.lineTo(signX - signSize * 0.34, zp.y - poleH - signSize * 0.18);
      ctx.lineTo(signX + signSize * 0.34, zp.y - poleH - signSize * 0.18);
      ctx.closePath();
      ctx.fill();
    }
    /* BrakeZone Cockpit v10.0 – Deel 8/20 */
    // 50 km/u Rijbaan links (-1.00 tot +0.22)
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

    // Rood fietspad (+0.22 tot +0.70)
    const cycleGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    cycleGrad.addColorStop(0, isWet ? '#6b1414' : '#991b1b');
    cycleGrad.addColorStop(1, isWet ? '#881337' : '#dc2626');
    ctx.fillStyle = cycleGrad;
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 0.22, horizonY);
    ctx.lineTo(centerX + topHalfW * 0.70, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 0.70, h);
    ctx.lineTo(centerX + bottomHalfW * 0.22, h);
    ctx.closePath();
    ctx.fill();

    // Verbrede parkeerstrook (+0.70 tot +1.22 -> auto's staan 100% op de klinkers, nooit op de stoep!)
    ctx.fillStyle = isWet ? '#334155' : '#64748b';
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 0.70, horizonY);
    ctx.lineTo(centerX + topHalfW * 1.22, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 1.22, h);
    ctx.lineTo(centerX + bottomHalfW * 0.70, h);
    ctx.closePath();
    ctx.fill();

    // Doorgetrokken kantlijnen
    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(centerX - topHalfW, horizonY);
    ctx.lineTo(centerX - bottomHalfW, h);
    ctx.moveTo(centerX + topHalfW * 0.70, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 0.70, h);
    ctx.stroke();

    // Middenstrepen op exacte meter-afstanden (1-op-1 synchroon met rijsnelheid!)
    for (let i = 0; i < roadDashes.length; i++) {
      const d = roadDashes[i];
      if (d.dist < -4 || d.dist > MAX_VIEW_M) continue;
      const pFar = projectZ(d.dist + 1.8, horizonY, eyeY, topHalfW, bottomHalfW);
      const pNear = projectZ(d.dist, horizonY, eyeY, topHalfW, bottomHalfW);
      const dashH = Math.max(1.2, pNear.y - pFar.y);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.22 + pNear.p * 0.65) + ')';
      // Exacte middenstreep op -0.39 * halfW
      ctx.fillRect(centerX - pNear.halfW * 0.39 - (1 + pNear.p * 1.5), pFar.y, 2 + pNear.p * 3, dashH);
      // Onderbroken fietspad-kantlijn op +0.22 * halfW
      ctx.fillRect(centerX + pNear.halfW * 0.22 - (0.8 + pNear.p * 1.2), pFar.y, 1.6 + pNear.p * 2.4, dashH);
    }

    // Straatkolken (putdeksels) langs de stoeprand
    for (let i = 0; i < drainGrates.length; i++) {
      const dg = drainGrates[i];
      if (dg.dist < -4 || dg.dist > MAX_VIEW_M) continue;
      const pr = projectZ(dg.dist, horizonY, eyeY, topHalfW, bottomHalfW);
      const gx = centerX + pr.halfW * 1.15;
      const gw = 2.5 + pr.p * 8;
      const gh = 1.5 + pr.p * 4;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(gx, pr.y - gh, gw, gh);
    }

    // Echt perspectivisch 3D-zebrapad (sluit exact aan op parkpad links & stoeprand rechts)
    if (zebra.active && zebra.dist > -6 && zebra.dist < MAX_VIEW_M) {
      const zFar = projectZ(zebra.dist + 2.6, horizonY, eyeY, topHalfW, bottomHalfW);
      const zNear = projectZ(zebra.dist - 2.6, horizonY, eyeY, topHalfW, bottomHalfW);

      const leftFar = centerX - zFar.halfW * 1.00;
      const rightFar = centerX + zFar.halfW * 0.68;
      const leftNear = centerX - zNear.halfW * 1.00;
      const rightNear = centerX + zNear.halfW * 0.68;

      const stripes = 9;
      ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.45 + zNear.p * 0.5) + ')';
      for (let s = 0; s < stripes; s++) {
        const u0 = (s + 0.16) / stripes;
        const u1 = (s + 0.84) / stripes;
        ctx.beginPath();
        ctx.moveTo(leftFar + (rightFar - leftFar) * u0, zFar.y);
        ctx.lineTo(leftFar + (rightFar - leftFar) * u1, zFar.y);
        ctx.lineTo(leftNear + (rightNear - leftNear) * u1, zNear.y);
        ctx.lineTo(leftNear + (rightNear - leftNear) * u0, zNear.y);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Verhoogde trottoirband (+1.22 tot +1.26), stoep (+1.26 tot +1.60) & voortuinen (+1.60 tot rand)
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 1.22, horizonY);
    ctx.lineTo(centerX + topHalfW * 1.26, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 1.26, h);
    ctx.lineTo(centerX + bottomHalfW * 1.22, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isWet ? '#64748b' : '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 1.26, horizonY);
    ctx.lineTo(centerX + topHalfW * 1.60, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 1.60, h);
    ctx.lineTo(centerX + bottomHalfW * 1.26, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isWet ? '#14532d' : '#16a34a';
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 1.60, horizonY);
    ctx.lineTo(w, horizonY);
    ctx.lineTo(w, h);
    ctx.lineTo(centerX + bottomHalfW * 1.60, h);
    ctx.closePath();
    ctx.fill();
    /* BrakeZone Cockpit v10.0 – Deel 9/20 */
    // Sub-pixel gedetailleerde parkbomen links (via projectZ op 1.45m ooghoogte)
    for (let i = parkTrees.length - 1; i >= 0; i--) {
      const tr = parkTrees[i];
      if (tr.dist < -5 || tr.dist > MAX_VIEW_M) continue;
      const pr = projectZ(tr.dist, horizonY, eyeY, topHalfW, bottomHalfW);
      const treeX = centerX - pr.halfW * tr.lateral;
      const trunkH = pr.eyeSpanY * (1.35 * tr.scale);
      const crownR = pr.eyeSpanY * (0.85 * tr.scale);

      // Zachte slagschaduw op het parkgras
      const shGrad = ctx.createRadialGradient(treeX - crownR * 0.32, pr.y, 1, treeX - crownR * 0.32, pr.y, crownR * 1.15);
      shGrad.addColorStop(0, 'rgba(2, 6, 23, 0.36)');
      shGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = shGrad;
      ctx.beginPath();
      ctx.ellipse(treeX - crownR * 0.32, pr.y, crownR * 1.15, 2 + pr.p * 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Stam met schorsverloop & wortelaanzet
      const trunkW = 2.4 + pr.p * 8.5;
      const barkGrad = ctx.createLinearGradient(treeX - trunkW, pr.y, treeX + trunkW, pr.y);
      barkGrad.addColorStop(0, '#290f02');
      barkGrad.addColorStop(0.45, '#5c280a');
      barkGrad.addColorStop(0.75, '#451a03');
      barkGrad.addColorStop(1, '#1c0a01');
      ctx.fillStyle = barkGrad;
      ctx.beginPath();
      ctx.moveTo(treeX - trunkW * 0.85, pr.y);
      ctx.lineTo(treeX - trunkW * 0.38, pr.y - trunkH);
      ctx.lineTo(treeX + trunkW * 0.38, pr.y - trunkH);
      ctx.lineTo(treeX + trunkW * 0.85, pr.y);
      ctx.closePath();
      ctx.fill();

      // Fijne schorslijnen
      if (pr.p > 0.22) {
        ctx.strokeStyle = 'rgba(24, 9, 1, 0.45)';
        ctx.lineWidth = 0.8 + pr.p * 1.1;
        ctx.beginPath();
        ctx.moveTo(treeX - trunkW * 0.15, pr.y - trunkH * 0.1);
        ctx.lineTo(treeX - trunkW * 0.08, pr.y - trunkH * 0.85);
        ctx.moveTo(treeX + trunkW * 0.18, pr.y - trunkH * 0.15);
        ctx.lineTo(treeX + trunkW * 0.10, pr.y - trunkH * 0.75);
        ctx.stroke();
      }

      // Hoofdtakken
      ctx.strokeStyle = '#3b1704';
      ctx.lineWidth = 1.1 + pr.p * 2.8;
      ctx.beginPath();
      ctx.moveTo(treeX, pr.y - trunkH * 0.84);
      ctx.lineTo(treeX - crownR * 0.48, pr.y - trunkH - crownR * 0.36);
      ctx.moveTo(treeX, pr.y - trunkH * 0.88);
      ctx.lineTo(treeX + crownR * 0.44, pr.y - trunkH - crownR * 0.32);
      ctx.stroke();

      // 4-laags bladerdak met zonlicht- en schaduwclusters
      const cy = pr.y - trunkH - crownR * 0.44;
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
    /* BrakeZone Cockpit v10.0 – Deel 10/20 */
    // Unieke Nederlandse rijtjeshuizen & gedetailleerde voortuinen rechts
    for (let i = houses.length - 1; i >= 0; i--) {
      const hs = houses[i];
      if (hs.dist < -6 || hs.dist > MAX_VIEW_M) continue;
      const pr = projectZ(hs.dist, horizonY, eyeY, topHalfW, bottomHalfW);
      const gardenX = centerX + pr.halfW * 1.60;
      const houseX = gardenX + 12 + pr.p * 42;
      const houseW = 46 + pr.p * 165;
      // Echte 2-laags Nederlandse woning (~5.2m goothoogte op 1.45m ooghoogte)
      const houseH = pr.eyeSpanY * 3.45;

      // 1. Gedetailleerde voortuin (3 verschillende tuinstijlen)
      const gardenDepth = houseX - gardenX;
      if (hs.gardenStyle === 0) {
        // Buxusheg + bloemperk met rode/gele bloemen
        const hedgeH = 6 + pr.p * 16;
        ctx.fillStyle = '#052e16';
        ctx.fillRect(gardenX + 1, pr.y - hedgeH, gardenDepth * 0.35, hedgeH);
        ctx.fillStyle = '#15803d';
        ctx.fillRect(gardenX + 1, pr.y - hedgeH, gardenDepth * 0.30, hedgeH * 0.9);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(gardenX + 1, pr.y - hedgeH, gardenDepth * 0.35, 1.5 + pr.p * 2.5);

        // Bloemperk met kleuraccenten
        ctx.fillStyle = '#3f2305';
        ctx.fillRect(gardenX + gardenDepth * 0.38, pr.y - (3 + pr.p * 8), gardenDepth * 0.55, 3 + pr.p * 8);
        if (pr.p > 0.18) {
          ctx.fillStyle = '#f43f5e';
          ctx.beginPath();
          ctx.arc(gardenX + gardenDepth * 0.52, pr.y - (3 + pr.p * 7), 1.5 + pr.p * 3.5, 0, Math.PI * 2);
          ctx.fillStyle = '#facc15';
          ctx.arc(gardenX + gardenDepth * 0.72, pr.y - (3 + pr.p * 7), 1.5 + pr.p * 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (hs.gardenStyle === 1) {
        // Houten voortuinhekje + klinkerpaadje naar de voordeur
        const fH = 5 + pr.p * 14;
        ctx.fillStyle = '#78350f';
        ctx.fillRect(gardenX + 2, pr.y - fH, 1.5 + pr.p * 3, fH);
        ctx.fillRect(gardenX + gardenDepth * 0.5, pr.y - fH, 1.5 + pr.p * 3, fH);
        ctx.fillRect(gardenX + 2, pr.y - fH * 0.75, gardenDepth * 0.55, 1.2 + pr.p * 2);
        // Klinkerpad
        ctx.fillStyle = '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(gardenX + 2, pr.y);
        ctx.lineTo(houseX, pr.y - (2 + pr.p * 6));
        ctx.lineTo(houseX, pr.y);
        ctx.closePath();
        ctx.fill();
      } else {
        // Hortensia-struiken & siergras
        const bushR = 4 + pr.p * 13;
        ctx.fillStyle = '#14532d';
        ctx.beginPath();
        ctx.arc(gardenX + gardenDepth * 0.45, pr.y - bushR * 0.6, bushR, 0, Math.PI * 2);
        ctx.fill();
        if (pr.p > 0.2) {
          ctx.fillStyle = '#c084fc';
          ctx.beginPath();
          ctx.arc(gardenX + gardenDepth * 0.42, pr.y - bushR * 0.8, bushR * 0.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 2. Bakstenen hoofdgevel met schaduwverloop & voeglijnen
      const wallGrad = ctx.createLinearGradient(houseX, pr.y - houseH, houseX + houseW, pr.y);
      wallGrad.addColorStop(0, hs.main);
      wallGrad.addColorStop(1, hs.shade);
      ctx.fillStyle = wallGrad;
      ctx.fillRect(houseX, pr.y - houseH, houseW, houseH);

      if (pr.p > 0.20) {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
        ctx.lineWidth = 0.7;
        const rowStep = 3.2 + pr.p * 4.8;
        ctx.beginPath();
        for (let wy = pr.y - houseH + rowStep; wy < pr.y; wy += rowStep) {
          ctx.moveTo(houseX, wy);
          ctx.lineTo(houseX + houseW, wy);
        }
        ctx.stroke();

        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(houseX + 1.5, pr.y - houseH, 1.2 + pr.p * 2.5, houseH);
      }

      // 3. Stenen erker / uitbouw beneden aan de voorzijde (bij 1 op de 3 huizen)
      if (hs.hasExtension) {
        const extW = 5 + pr.p * 18;
        const extH = houseH * 0.44;
        ctx.fillStyle = hs.shade;
        ctx.fillRect(houseX - extW, pr.y - extH, extW, extH);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(houseX - extW - 1, pr.y - extH, extW + 1, 1.5 + pr.p * 3);
        // Erkerraam
        ctx.fillStyle = hs.litWindow ? '#fef08a' : '#1e293b';
        ctx.fillRect(houseX - extW * 0.85, pr.y - extH * 0.82, extW * 0.7, extH * 0.52);
      }
      /* BrakeZone Cockpit v10.0 – Deel 11/20 */
      // 4. Schoorsteen met loodslab & dekplaat
      if (hs.hasChimney) {
        ctx.fillStyle = hs.shade;
        ctx.fillRect(houseX + houseW * 0.22, pr.y - houseH * 1.38, 4.5 + pr.p * 12, 8 + pr.p * 22);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(houseX + houseW * 0.21, pr.y - houseH * 1.39, 5.5 + pr.p * 14, 1.5 + pr.p * 2.5);
      }

      // 5. Gevarieerde dakvormen (puntdak, tuitgevel-accent of schilddak) + witte dakgoot
      ctx.fillStyle = hs.roof;
      ctx.beginPath();
      if (hs.roofStyle === 1) {
        // Bakstenen tuitgevel aan de voorzijde
        ctx.moveTo(houseX - 3 * pr.p, pr.y - houseH);
        ctx.lineTo(houseX + houseW * 0.35, pr.y - houseH * 1.34);
        ctx.lineTo(houseX + houseW, pr.y - houseH);
      } else if (hs.roofStyle === 2) {
        // Schilddak / mansarde
        ctx.moveTo(houseX - 4 * pr.p, pr.y - houseH);
        ctx.lineTo(houseX + houseW * 0.25, pr.y - houseH * 1.28);
        ctx.lineTo(houseX + houseW * 0.75, pr.y - houseH * 1.28);
        ctx.lineTo(houseX + houseW, pr.y - houseH);
      } else {
        // Klassiek Nederlands puntdak
        ctx.moveTo(houseX - 4 * pr.p, pr.y - houseH);
        ctx.lineTo(houseX + houseW * 0.45, pr.y - houseH * 1.35);
        ctx.lineTo(houseX + houseW, pr.y - houseH);
      }
      ctx.closePath();
      ctx.fill();

      // Dakpan-rijen bij dichtbijzijnde woningen
      if (pr.p > 0.26) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let r = 0.25; r < 1; r += 0.25) {
          const ry = pr.y - houseH - (houseH * 0.32) * r;
          const rxLeft = houseX - 3 * pr.p + (houseW * 0.38) * r;
          const rxRight = houseX + houseW - (houseW * 0.45) * r;
          ctx.moveTo(rxLeft, ry);
          ctx.lineTo(rxRight, ry);
        }
        ctx.stroke();
      }

      // Dakkapel bovenin het dak (bij 50% van de huizen)
      if (hs.hasDormer) {
        const dX = houseX + houseW * 0.14;
        const dY = pr.y - houseH * 1.22;
        const dW = 10 + pr.p * 28;
        const dH = 8 + pr.p * 22;
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(dX, dY, dW, dH);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(dX - 1.5, dY - 2, dW + 3, 2.5);
        ctx.fillStyle = hs.litWindow ? '#fef08a' : '#1e293b';
        ctx.fillRect(dX + dW * 0.15, dY + dH * 0.18, dW * 0.7, dH * 0.65);
      }

      // Witte dakgoot
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(houseX - 3.5 * pr.p, pr.y - houseH, houseW + 3.5 * pr.p, 1.5 + pr.p * 3.2);

      // 6. Voordeur met bovenlicht
      const doorX = houseX + 6 + pr.p * 14;
      const doorW = 6.5 + pr.p * 18;
      const doorH = houseH * 0.35;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(doorX, pr.y - doorH, doorW, doorH);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(doorX + 1, pr.y - doorH + 1, doorW - 2, doorH * 0.22);

      // 7. Ramen met witte kozijnen, gordijnen aan de zijkant, kruisroede & glasglans
      const winW = 10 + pr.p * 27;
      const winH = 12 + pr.p * 35;
      const winPositions = [
        { x: houseX + 7 + pr.p * 15, y: pr.y - houseH * 0.84 },
        { x: houseX + 20 + pr.p * 48, y: pr.y - houseH * 0.44 }
      ];
      winPositions.forEach(wp => {
        ctx.fillStyle = hs.litWindow ? '#fef08a' : '#1e293b';
        ctx.fillRect(wp.x, wp.y, winW, winH);

        // Gordijnen links en rechts achter het raam
        if (pr.p > 0.2) {
          ctx.fillStyle = hs.curtainColor;
          ctx.fillRect(wp.x, wp.y, winW * 0.18, winH);
          ctx.fillRect(wp.x + winW * 0.82, wp.y, winW * 0.18, winH);
        }

        // Diagonale glasreflectie
        ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.beginPath();
        ctx.moveTo(wp.x, wp.y);
        ctx.lineTo(wp.x + winW * 0.65, wp.y);
        ctx.lineTo(wp.x, wp.y + winH * 0.65);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1 + pr.p * 1.5;
        ctx.strokeRect(wp.x, wp.y, winW, winH);
        ctx.beginPath();
        ctx.moveTo(wp.x, wp.y + winH * 0.34);
        ctx.lineTo(wp.x + winW, wp.y + winH * 0.34);
        ctx.stroke();
      });
    }
        /* BrakeZone Cockpit v10.0 – Deel 12/20 */
    // Geparkeerde personenauto's & hoge bestelbussen (100% binnen parkeervak +0.72 tot +1.16)
    for (let i = parkedVehicles.length - 1; i >= 0; i--) {
      const car = parkedVehicles[i];
      if (car.dist < -5 || car.dist > MAX_VIEW_M) continue;
      if (zebra.active && Math.abs(car.dist - zebra.dist) < 9.5) continue;

      const pr = projectZ(car.dist, horizonY, eyeY, topHalfW, bottomHalfW);
      const bayLeftX = centerX + pr.halfW * 0.73;
      const carW = pr.halfW * 0.43; // reikt tot 1.16 * halfW -> ruim binnen trottoirband op 1.22!
      // Exacte 3D-hoogte op 1.45m ooghoogte: personenauto (1.52m) net op horizon, bestelbus (2.15m) hoog erboven!
      const carH = pr.eyeSpanY * (car.heightM / EYE_HEIGHT_M);

      // Vaste witte parkeervak-lijn achter dit voertuig
      ctx.fillStyle = 'rgba(255,255,255,' + (0.28 + pr.p * 0.65) + ')';
      ctx.fillRect(centerX + pr.halfW * 0.70, pr.y + 1, pr.halfW * 0.51, 1.5 + pr.p * 2.5);

      // Zachte slagschaduw onder het voertuig
      const shGrad = ctx.createRadialGradient(bayLeftX + carW * 0.5, pr.y, 1, bayLeftX + carW * 0.5, pr.y, carW * 0.68);
      shGrad.addColorStop(0, 'rgba(2, 6, 23, 0.72)');
      shGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = shGrad;
      ctx.fillRect(bayLeftX - 4, pr.y - 3, carW + 8, 7);

      // Brede achterbanden met profiel
      ctx.fillStyle = '#090d16';
      ctx.beginPath();
      ctx.roundRect(bayLeftX + carW * 0.05, pr.y - 4.5 - pr.p * 3.5, carW * 0.20, 5.5 + pr.p * 3.5, 2);
      ctx.roundRect(bayLeftX + carW * 0.75, pr.y - 4.5 - pr.p * 3.5, carW * 0.20, 5.5 + pr.p * 3.5, 2);
      ctx.fill();

      if (car.isVan) {
        // HOGE BESTELBUS (2.15m -> steekt hoog boven de horizon uit en blokkeert zicht!)
        const vanGrad = ctx.createLinearGradient(bayLeftX, pr.y - carH, bayLeftX + carW, pr.y);
        vanGrad.addColorStop(0, car.body);
        vanGrad.addColorStop(0.6, car.mid);
        vanGrad.addColorStop(1, car.dark);
        ctx.fillStyle = vanGrad;
        ctx.beginPath();
        ctx.roundRect(bayLeftX, pr.y - carH, carW, carH * 0.96, 3.5 + pr.p * 5);
        ctx.fill();

        // Verhoogd dakprofiel
        ctx.fillStyle = car.dark;
        ctx.fillRect(bayLeftX + carW * 0.08, pr.y - carH + 1, carW * 0.84, 2 + pr.p * 4);

        // Dubbele achterdeuren met middenspleet & scharnieren
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
        ctx.lineWidth = 1 + pr.p * 1.4;
        ctx.beginPath();
        ctx.moveTo(bayLeftX + carW * 0.5, pr.y - carH * 0.92);
        ctx.lineTo(bayLeftX + carW * 0.5, pr.y - carH * 0.14);
        ctx.stroke();

        // Twee getinte achterruiten hoog in de deuren
        ctx.fillStyle = '#090d16';
        ctx.beginPath();
        ctx.roundRect(bayLeftX + carW * 0.11, pr.y - carH * 0.87, carW * 0.35, carH * 0.27, 2);
        ctx.roundRect(bayLeftX + carW * 0.54, pr.y - carH * 0.87, carW * 0.35, carH * 0.27, 2);
        ctx.fill();

        // Hoog geplaatst derde remlicht
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(bayLeftX + carW * 0.42, pr.y - carH * 0.95, carW * 0.16, 1.5 + pr.p * 2.5);

        // Grote bus-buitenspiegel op arm
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(bayLeftX - carW * 0.11, pr.y - carH * 0.62, carW * 0.11, carH * 0.14);
      } else {
        // PERSONENAUTO (1.52m)
        const bodyGrad = ctx.createLinearGradient(bayLeftX, pr.y - carH * 0.6, bayLeftX + carW, pr.y);
        bodyGrad.addColorStop(0, car.body);
        bodyGrad.addColorStop(0.55, car.mid);
        bodyGrad.addColorStop(1, car.dark);
        ctx.fillStyle = bodyGrad;
        ctx.beginPath();
        ctx.roundRect(bayLeftX, pr.y - carH * 0.58, carW, carH * 0.54, 3 + pr.p * 5);
        ctx.fill();

        const roofGrad = ctx.createLinearGradient(bayLeftX, pr.y - carH, bayLeftX, pr.y - carH * 0.54);
        roofGrad.addColorStop(0, car.body);
        roofGrad.addColorStop(1, car.mid);
        ctx.fillStyle = roofGrad;
        ctx.beginPath();
        ctx.roundRect(bayLeftX + carW * 0.11, pr.y - carH, carW * 0.78, carH * 0.46, 4 + pr.p * 6);
        ctx.fill();

        // Getinte achterruit met glasreflectie
        ctx.fillStyle = '#090d16';
        ctx.beginPath();
        ctx.roundRect(bayLeftX + carW * 0.17, pr.y - carH * 0.92, carW * 0.66, carH * 0.34, 2.5 + pr.p * 3);
        ctx.fill();

        ctx.fillStyle = 'rgba(186, 230, 253, 0.22)';
        ctx.beginPath();
        ctx.moveTo(bayLeftX + carW * 0.19, pr.y - carH * 0.90);
        ctx.lineTo(bayLeftX + carW * 0.55, pr.y - carH * 0.90);
        ctx.lineTo(bayLeftX + carW * 0.28, pr.y - carH * 0.60);
        ctx.lineTo(bayLeftX + carW * 0.19, pr.y - carH * 0.60);
        ctx.closePath();
        ctx.fill();

        // Buitenspiegel
        ctx.fillStyle = car.mid;
        ctx.beginPath();
        ctx.roundRect(bayLeftX - carW * 0.09, pr.y - carH * 0.63, carW * 0.09, carH * 0.11, 2);
        ctx.fill();
      }
            /* BrakeZone Cockpit v10.0 – Deel 13/20 */
      // Achterbumper, uitlaat & Nederlandse gele kentekenplaat met blauw NL-vlak
      ctx.fillStyle = car.trim;
      ctx.fillRect(bayLeftX + carW * 0.03, pr.y - carH * 0.14, carW * 0.94, carH * 0.10);
      const plateX = bayLeftX + carW * 0.35;
      const plateY = pr.y - carH * 0.26;
      const plateW = carW * 0.30;
      const plateH = carH * 0.085;
      ctx.fillStyle = '#facc15';
      ctx.fillRect(plateX, plateY, plateW, plateH);
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(plateX, plateY, plateW * 0.16, plateH);

      // LED Achterlichten (lichten fel op wanneer bestuurder uitstapt)
      ctx.fillStyle = car.hintActive ? '#ff1e1e' : '#991b1b';
      ctx.beginPath();
      ctx.roundRect(bayLeftX + carW * 0.05, pr.y - carH * 0.46, carW * 0.20, carH * 0.12, 2);
      ctx.roundRect(bayLeftX + carW * 0.75, pr.y - carH * 0.46, carW * 0.20, carH * 0.12, 2);
      ctx.fill();

      // 3D-geproportioneerd openzwaaiend autoportier (past exact op de carrosserie- en raamlijn!)
      if (i === targetCarIndex && doorOpenAngle > 0.02) {
        const swingW = carW * 0.56 * doorOpenAngle;
        const hingeX = bayLeftX + carW * 0.02;
        const tipX = hingeX - swingW;

        const sillY = pr.y - carH * 0.13; // onderdorpel portier
        const beltY = pr.y - carH * 0.56; // taillelijn (overgang metaal -> raam)
        const roofY = pr.y - carH * 0.95; // bovenkant raamstijl

        // 1. Uitstappende bestuurder (schouder + hoofd) achter het geopende portier
        if (doorOpenAngle > 0.30) {
          const personX = hingeX - swingW * 0.38;
          ctx.fillStyle = '#1e293b';
          ctx.beginPath();
          ctx.ellipse(personX, beltY + carH * 0.06, 4 + pr.p * 9, 5 + pr.p * 11, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fed7aa';
          ctx.beginPath();
          ctx.arc(personX, beltY - carH * 0.14, 2.8 + pr.p * 6.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // 2. Onderste metalen deurpaneel (binnenzijde met donkere deurbekleding & armleuning)
        const doorBodyGrad = ctx.createLinearGradient(hingeX, beltY, tipX, sillY);
        doorBodyGrad.addColorStop(0, car.dark);
        doorBodyGrad.addColorStop(0.5, '#1e293b');
        doorBodyGrad.addColorStop(1, car.mid);
        ctx.fillStyle = doorBodyGrad;
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(hingeX, sillY);
        ctx.lineTo(tipX, sillY + pr.p * 4.5);
        ctx.lineTo(tipX, beltY + pr.p * 3.0);
        ctx.lineTo(hingeX, beltY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Armleuning & deurgreep aan de binnenzijde
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(tipX + swingW * 0.18, beltY + (sillY - beltY) * 0.32, swingW * 0.62, 2 + pr.p * 4);

        // 3. Bovenste raamkozijn (B-stijl & dakboog) + halfopen zijruit met glasglans
        ctx.strokeStyle = car.mid;
        ctx.lineWidth = 2 + pr.p * 3.2;
        ctx.beginPath();
        ctx.moveTo(hingeX, beltY);
        ctx.lineTo(hingeX + carW * 0.08, roofY);
        ctx.lineTo(tipX + swingW * 0.14, roofY + pr.p * 2.5);
        ctx.lineTo(tipX, beltY + pr.p * 3.0);
        ctx.stroke();

        ctx.fillStyle = 'rgba(186, 230, 253, 0.34)';
        ctx.beginPath();
        ctx.moveTo(hingeX + 1, beltY);
        ctx.lineTo(hingeX + carW * 0.07, roofY + 1);
        ctx.lineTo(tipX + swingW * 0.15, roofY + pr.p * 2.5);
        ctx.lineTo(tipX + 1, beltY + pr.p * 3.0);
        ctx.closePath();
        ctx.fill();

        // 4. Rode veiligheidsreflector op de kopse rand van het open portier
        ctx.fillStyle = '#ff1e1e';
        ctx.fillRect(tipX - (1 + pr.p * 1.5), beltY + (sillY - beltY) * 0.45, 2.5 + pr.p * 2.5, (sillY - beltY) * 0.32);
      }
    }
    /* BrakeZone Cockpit v10.0 – Deel 14/20 */
    // Overstekende voetganger op het zebrapad
    if (zebra.active && zebra.hasPedestrian && zebra.dist > -6 && zebra.dist < MAX_VIEW_M) {
      const pr = projectZ(zebra.dist, horizonY, eyeY, topHalfW, bottomHalfW);
      const pedScreenX = centerX + pr.halfW * zebra.pedX;
      const pedH = pr.eyeSpanY * 1.18; // realistische voetgangerslengte (~1.72m)
      const stride = Math.sin(zebra.pedWalkPhase) * (2.2 + pr.p * 7.2);

      // Zachte slagschaduw op de zebrastrepen
      ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
      ctx.beginPath();
      ctx.ellipse(pedScreenX, pr.y, 3 + pr.p * 8, 1.5 + pr.p * 2.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Benen met bewegende stap
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2 + pr.p * 3.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pedScreenX, pr.y - pedH * 0.42);
      ctx.lineTo(pedScreenX - stride, pr.y);
      ctx.moveTo(pedScreenX, pr.y - pedH * 0.42);
      ctx.lineTo(pedScreenX + stride, pr.y);
      ctx.stroke();

      // Rugzak & jas
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(pedScreenX + (1.5 + pr.p * 3.5), pr.y - pedH * 0.74, 2.5 + pr.p * 5, pedH * 0.30, 2);
      ctx.fill();

      ctx.fillStyle = zebra.pedColor;
      ctx.beginPath();
      ctx.roundRect(pedScreenX - (2.8 + pr.p * 6.5), pr.y - pedH * 0.78, 5.6 + pr.p * 13, pedH * 0.4, 2.5 + pr.p * 3.5);
      ctx.fill();

      // Zwaaiende arm
      ctx.strokeStyle = zebra.pedColor;
      ctx.lineWidth = 1.6 + pr.p * 3.0;
      ctx.beginPath();
      ctx.moveTo(pedScreenX, pr.y - pedH * 0.72);
      ctx.lineTo(pedScreenX + stride * 0.7, pr.y - pedH * 0.46);
      ctx.stroke();

      // Hoofd & haar
      ctx.fillStyle = '#fed7aa';
      ctx.beginPath();
      ctx.arc(pedScreenX, pr.y - pedH * 0.89, 2.4 + pr.p * 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#451a03';
      ctx.beginPath();
      ctx.arc(pedScreenX + (0.6 + pr.p * 1.4), pr.y - pedH * 0.91, 2.2 + pr.p * 4.8, -0.5, Math.PI * 1.1);
      ctx.fill();
    }

    // Tegenliggers op de linker rijstrook (-1.00 tot -0.39 -> gecentreerd op -0.70, breedte 0.42 -> van -0.91 tot -0.49!)
    oncomingCars.forEach(oc => {
      if (oc.dist > -12 && oc.dist < MAX_VIEW_M) {
        const pr = projectZ(oc.dist, horizonY, eyeY, topHalfW, bottomHalfW);
        const ocW = pr.halfW * 0.42;
        const ocH = pr.eyeSpanY * (1.52 / EYE_HEIGHT_M);
        const ocX = centerX - pr.halfW * 0.91;

        // Slagschaduw & banden
        ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
        ctx.fillRect(ocX - 2, pr.y - 2, ocW + 4, 4.5);
        ctx.fillStyle = '#090d16';
        ctx.fillRect(ocX + ocW * 0.06, pr.y - 4, ocW * 0.18, 5);
        ctx.fillRect(ocX + ocW * 0.76, pr.y - 4, ocW * 0.18, 5);

        // Carrosserie & cabine met 3D-kleurverloop
        const ocGrad = ctx.createLinearGradient(ocX, pr.y - ocH, ocX + ocW, pr.y);
        ocGrad.addColorStop(0, oc.body);
        ocGrad.addColorStop(0.55, oc.mid);
        ocGrad.addColorStop(1, oc.dark);
        ctx.fillStyle = ocGrad;
        ctx.beginPath();
        ctx.roundRect(ocX, pr.y - ocH * 0.58, ocW, ocH * 0.54, 3 + pr.p * 5);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(ocX + ocW * 0.12, pr.y - ocH, ocW * 0.76, ocH * 0.46, 3 + pr.p * 5);
        ctx.fill();

        // Voorruit met reflectie, grille & gele voor-kentekenplaat
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.roundRect(ocX + ocW * 0.17, pr.y - ocH * 0.91, ocW * 0.66, ocH * 0.33, 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.fillRect(ocX + ocW * 0.2, pr.y - ocH * 0.88, ocW * 0.28, ocH * 0.26);

        ctx.fillStyle = '#090d16';
        ctx.fillRect(ocX + ocW * 0.32, pr.y - ocH * 0.32, ocW * 0.36, ocH * 0.16);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(ocX + ocW * 0.38, pr.y - ocH * 0.15, ocW * 0.24, ocH * 0.07);

        // Koplampen met warme lichtgloed
        const lx1 = ocX + ocW * 0.18;
        const lx2 = ocX + ocW * 0.82;
        const ly = pr.y - ocH * 0.28;
        const glowR = 5 + pr.p * 14;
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
        ctx.arc(lx1, ly, 1.8 + pr.p * 3.8, 0, Math.PI * 2);
        ctx.arc(lx2, ly, 1.8 + pr.p * 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    /* BrakeZone Cockpit v10.0 – Deel 15/20 */
    // Inhalende auto's op rechter rijstrook (-0.39 tot +0.22 -> van -0.30 tot +0.12, ruim vrij van middenstreep!)
    rearCars.forEach(rc => {
      if (rc.dist <= 2 && rc.dist > -MAX_VIEW_M) {
        const fwdDist = -rc.dist;
        const pr = projectZ(fwdDist, horizonY, eyeY, topHalfW, bottomHalfW);
        const rcW = pr.halfW * 0.42;
        const rcH = pr.eyeSpanY * (1.52 / EYE_HEIGHT_M);
        const rcX = centerX - pr.halfW * 0.30;

        // Slagschaduw & banden
        ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
        ctx.fillRect(rcX - 2, pr.y - 2, rcW + 4, 4.5);
        ctx.fillStyle = '#090d16';
        ctx.fillRect(rcX + rcW * 0.06, pr.y - 4, rcW * 0.18, 5);
        ctx.fillRect(rcX + rcW * 0.76, pr.y - 4, rcW * 0.18, 5);

        // Carrosserie & cabine met 3D-kleurverloop
        const rcGrad = ctx.createLinearGradient(rcX, pr.y - rcH, rcX + rcW, pr.y);
        rcGrad.addColorStop(0, rc.body);
        rcGrad.addColorStop(0.55, rc.mid);
        rcGrad.addColorStop(1, rc.dark);
        ctx.fillStyle = rcGrad;
        ctx.beginPath();
        ctx.roundRect(rcX, pr.y - rcH * 0.58, rcW, rcH * 0.54, 3 + pr.p * 5);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(rcX + rcW * 0.12, pr.y - rcH, rcW * 0.76, rcH * 0.46, 3 + pr.p * 5);
        ctx.fill();

        // Achterruit met reflectie & buitenspiegels
        ctx.fillStyle = '#090d16';
        ctx.beginPath();
        ctx.roundRect(rcX + rcW * 0.17, pr.y - rcH * 0.91, rcW * 0.66, rcH * 0.33, 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(186, 230, 253, 0.22)';
        ctx.fillRect(rcX + rcW * 0.20, pr.y - rcH * 0.88, rcW * 0.26, rcH * 0.26);

        // Gele kentekenplaat & LED-remlichten
        ctx.fillStyle = '#facc15';
        ctx.fillRect(rcX + rcW * 0.36, pr.y - rcH * 0.28, rcW * 0.28, rcH * 0.09);

        ctx.fillStyle = rc.braking ? '#ff1e1e' : '#991b1b';
        ctx.beginPath();
        ctx.roundRect(rcX + rcW * 0.06, pr.y - rcH * 0.46, rcW * 0.21, rcH * 0.13, 2);
        ctx.roundRect(rcX + rcW * 0.73, pr.y - rcH * 0.46, rcW * 0.21, rcH * 0.13, 2);
        ctx.fill();
      }
    });

    // Regen bij nat wegdek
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
    /* BrakeZone Cockpit v10.0 – Deel 16/20 */
    // First-Person Fatbike Stuur & Cockpit
    const steerShift = playerLaneOffset * (bottomHalfW * 0.72);
    const barCenterX = centerX + bottomHalfW * 0.46 + steerShift;
    const barY = h - 40 + (isHoldingBrake ? 6 : 0);

    // Remkabels voor het stuur langs
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 75, barY + 6);
    ctx.quadraticCurveTo(barCenterX - 30, barY + 38, barCenterX, barY + 46);
    ctx.moveTo(barCenterX + 75, barY + 6);
    ctx.quadraticCurveTo(barCenterX + 30, barY + 38, barCenterX, barY + 46);
    ctx.stroke();

    // Stuurbuis & stuurpen met metallic glans
    const barGrad = ctx.createLinearGradient(barCenterX, barY - 14, barCenterX, barY + 14);
    barGrad.addColorStop(0, '#334155');
    barGrad.addColorStop(0.5, '#0f172a');
    barGrad.addColorStop(1, '#020617');
    ctx.strokeStyle = barGrad;
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(barCenterX - 98, barY + 12);
    ctx.quadraticCurveTo(barCenterX, barY - 12, barCenterX + 98, barY + 12);
    ctx.stroke();

    // Fietsbel rechts naast het display
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(barCenterX + 52, barY - 6, 7.5, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(barCenterX + 49, barY - 6, 6, 3);

    // Ergonomische handvatten links & rechts
    ctx.strokeStyle = selectedSpeed > 30 ? '#dc2626' : '#0284c7';
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 106, barY + 14);
    ctx.lineTo(barCenterX - 68, barY + 5);
    ctx.moveTo(barCenterX + 68, barY + 5);
    ctx.lineTo(barCenterX + 106, barY + 14);
    ctx.stroke();

    // Zwarte borgklemmen van de handvatten
    ctx.fillStyle = '#090d16';
    ctx.fillRect(barCenterX - 70, barY - 2, 5, 14);
    ctx.fillRect(barCenterX + 65, barY - 2, 5, 14);

    // Hydraulische schijfremhendels (knijpen naar binnen bij remmen)
    const pull = isHoldingBrake ? 7.5 : 0;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 66, barY + 2);
    ctx.lineTo(barCenterX - 96, barY + 4 + pull);
    ctx.moveTo(barCenterX + 66, barY + 2);
    ctx.lineTo(barCenterX + 96, barY + 4 + pull);
    ctx.stroke();

    // E-bike LCD Display met glasglans, snelheid & remdrukbalk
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
        /* BrakeZone Cockpit v10.0 – Deel 17/20 */
    // Ultra-gedetailleerde achteruitkijkspiegel links op het stuur
    const mirW = 86;
    const mirH = 52;
    const mirX = Math.max(10, barCenterX - 130);
    const mirY = barY - 64;

    // Spiegelarm met kogelgewricht
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(barCenterX - 84, barY + 4);
    ctx.lineTo(mirX + mirW * 0.65, mirY + mirH);
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(mirX, mirY, mirW, mirH, 11);
    ctx.clip();

    // Lucht & bomenreflectie bovenin de spiegel
    const mirSkyGrad = ctx.createLinearGradient(mirX, mirY, mirX, mirY + mirH * 0.35);
    mirSkyGrad.addColorStop(0, isWet ? '#334155' : '#0284c7');
    mirSkyGrad.addColorStop(1, isWet ? '#64748b' : '#bae6fd');
    ctx.fillStyle = mirSkyGrad;
    ctx.fillRect(mirX, mirY, mirW, mirH * 0.35);

    ctx.fillStyle = isWet ? '#0f3d22' : '#15803d';
    ctx.fillRect(mirX, mirY + mirH * 0.24, mirW, mirH * 0.12);

    // Perspectivisch wegdek & rood fietspad in de spiegel
    ctx.fillStyle = '#334155';
    ctx.fillRect(mirX, mirY + mirH * 0.34, mirW, mirH * 0.66);
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.moveTo(mirX, mirY + mirH * 0.34);
    ctx.lineTo(mirX + mirW * 0.22, mirY + mirH * 0.34);
    ctx.lineTo(mirX + mirW * 0.32, mirY + mirH);
    ctx.lineTo(mirX, mirY + mirH);
    ctx.closePath();
    ctx.fill();

    // Middenstreep in spiegel
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(mirX + mirW * 0.56, mirY + mirH * 0.34);
    ctx.lineTo(mirX + mirW * 0.72, mirY + mirH);
    ctx.stroke();

    // Dichtstbijzijnde achteropkomende auto in hoog 3D-detail
    let closestRear = null;
    rearCars.forEach(rc => {
      if (rc.dist > 0 && rc.dist < 32 && (!closestRear || rc.dist < closestRear.dist)) {
        closestRear = rc;
      }
    });

    if (closestRear) {
      const mNorm = 1 - closestRear.dist / 32;
      const mp = mNorm * mNorm;
      const rcW = 12 + mp * 38;
      const rcH = 9 + mp * 24;
      const rcX = mirX + mirW * 0.52 - rcW * 0.5;
      const rcY = mirY + mirH * 0.36 + mp * 20;

      // Slagschaduw & banden
      ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
      ctx.fillRect(rcX - 1, rcY + rcH - 1, rcW + 2, 3);
      ctx.fillStyle = '#090d16';
      ctx.fillRect(rcX + rcW * 0.08, rcY + rcH - 2, rcW * 0.18, 3.5);
      ctx.fillRect(rcX + rcW * 0.74, rcY + rcH - 2, rcW * 0.18, 3.5);

      // Motorkap & onderbouw met 3D-kleurverloop
      const mCarGrad = ctx.createLinearGradient(rcX, rcY, rcX + rcW, rcY + rcH);
      mCarGrad.addColorStop(0, closestRear.body);
      mCarGrad.addColorStop(1, closestRear.dark);
      ctx.fillStyle = mCarGrad;
      ctx.beginPath();
      ctx.roundRect(rcX, rcY + rcH * 0.42, rcW, rcH * 0.54, 2.5);
      ctx.fill();

      // Cabine & voorruit met glasglans
      ctx.beginPath();
      ctx.roundRect(rcX + rcW * 0.13, rcY, rcW * 0.74, rcH * 0.46, 3);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(rcX + rcW * 0.18, rcY + rcH * 0.08, rcW * 0.64, rcH * 0.32);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.32)';
      ctx.fillRect(rcX + rcW * 0.21, rcY + rcH * 0.10, rcW * 0.25, rcH * 0.26);

      // Buitenspiegels, grille & gele kentekenplaat
      ctx.fillStyle = closestRear.mid;
      ctx.fillRect(rcX - rcW * 0.08, rcY + rcH * 0.38, rcW * 0.08, rcH * 0.12);
      ctx.fillRect(rcX + rcW, rcY + rcH * 0.38, rcW * 0.08, rcH * 0.12);
      ctx.fillStyle = '#090d16';
      ctx.fillRect(rcX + rcW * 0.32, rcY + rcH * 0.64, rcW * 0.36, rcH * 0.16);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(rcX + rcW * 0.38, rcY + rcH * 0.82, rcW * 0.24, rcH * 0.09);

      // Koplampen met lichtgloed
      const hlY = rcY + rcH * 0.68;
      const hlR = 2 + mp * 4.5;
      ctx.fillStyle = 'rgba(254, 240, 138, 0.55)';
      ctx.beginPath();
      ctx.arc(rcX + rcW * 0.20, hlY, hlR * 1.8, 0, Math.PI * 2);
      ctx.arc(rcX + rcW * 0.80, hlY, hlR * 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(rcX + rcW * 0.20, hlY, hlR * 0.75, 0, Math.PI * 2);
      ctx.arc(rcX + rcW * 0.80, hlY, hlR * 0.75, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtiele glasglans over het spiegeloppervlak
    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.beginPath();
    ctx.moveTo(mirX, mirY);
    ctx.lineTo(mirX + mirW * 0.45, mirY);
    ctx.lineTo(mirX, mirY + mirH * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
        /* BrakeZone Cockpit v10.0 – Deel 18/20 */
    // Spiegelrand & claxon-waarschuwing
    ctx.strokeStyle = hornVisualTimer > 0 ? '#ef4444' : '#cbd5e1';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(mirX, mirY, mirW, mirH, 11);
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

  function cockpitLoop(now) {
    if (!lastFrameTime) lastFrameTime = now;
    const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
    lastFrameTime = now;

    if (hornVisualTimer > 0) hornVisualTimer = Math.max(0, hornVisualTimer - dt);
    playerLaneOffset += (targetLaneOffset - playerLaneOffset) * 10 * dt;

    // Wolken bewegen realistisch: zachte winddrift + zeer trage parallax bij rijden
    const vParallax = state === 'driving' ? (currentSpeed / 3.6) * 0.00045 : 0;
    clouds.forEach(cl => {
      cl.x -= (cl.drift + vParallax) * dt;
      if (cl.x < -0.18) cl.x = 1.18;
    });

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

      // Middenstrepen & straatkolken op exacte meters -> 100% synchroon met echte rijsnelheid!
      roadDashes.forEach(d => {
        d.dist -= vMs * dt;
        if (d.dist < -6) d.dist += 24 * 6.5;
      });

      drainGrates.forEach(dg => {
        dg.dist -= vMs * dt;
        if (dg.dist < -6) dg.dist += 12 * 13;
      });
            /* BrakeZone Cockpit v10.0 – Deel 19/20 */
      parkedVehicles.forEach((c, idx) => {
        c.dist -= vMs * dt;
        if (c.dist < -8 && idx !== targetCarIndex) {
          let maxD = 0;
          parkedVehicles.forEach(other => { if (other.dist > maxD) maxD = other.dist; });
          const nextSpec = createVehicleSpec(idx);
          c.dist = Math.max(125, maxD + 11.5);
          c.isVan = nextSpec.isVan;
          c.heightM = nextSpec.heightM;
          c.body = nextSpec.body;
          c.mid = nextSpec.mid;
          c.dark = nextSpec.dark;
          c.trim = nextSpec.trim;
          c.hintActive = false;
        }
      });

      houses.forEach((hs, idx) => {
        hs.dist -= vMs * dt;
        if (hs.dist < -8) {
          let maxD = 0;
          houses.forEach(other => { if (other.dist > maxD) maxD = other.dist; });
          const nextHouse = createHouseSpec(idx + Math.floor(Math.random() * 5));
          Object.assign(hs, nextHouse);
          hs.dist = Math.max(135, maxD + 10.5);
        }
      });

      parkTrees.forEach(tr => {
        tr.dist -= vMs * dt;
        if (tr.dist < -8) tr.dist += 20 * 7.2;
      });

      fencePosts.forEach(fp => {
        fp.dist -= vMs * dt;
        if (fp.dist < -6) fp.dist += 40 * 3.8;
      });

      const elapsed = now - stateStartTime;

      // Stap 1: Zebrapad activeren (55% kans op overstekende voetganger, 45% leeg zebrapad)
      if (!zebra.active && !zebraCompleted && elapsed >= zebraTriggerTime) {
        zebra.active = true;
        zebra.dist = 44;
        zebra.hasPedestrian = Math.random() < 0.55;
        zebra.pedX = 1.32;
        zebra.crossed = false;
      }

      // Zebrapad & voetganger updaten (rit loopt na het zebrapad altijd door!)
      if (zebra.active) {
        zebra.dist -= vMs * dt;
        if (zebra.hasPedestrian && zebra.dist < 42 && !zebra.crossed) {
          zebra.pedWalkPhase += 9 * dt;
          zebra.pedX -= 0.42 * dt;
          if (zebra.pedX < -1.18) zebra.crossed = true;
        }

        if (zebra.hasPedestrian && !zebra.crossed) {
          const playerCycleX = 0.46 + playerLaneOffset * 0.72;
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
      /* BrakeZone Cockpit v10.0 – Deel 20/20 (Slot) */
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
