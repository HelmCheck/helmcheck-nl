/* BrakeZone Cockpit v6.0 – High-Detail Verkeers-, Portier- & Zebrapad-Simulator (Deel 1/7) */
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
  let selectedDecel = 6.8;
  let selectedWeather = 'Droog asfalt';

  let state = 'idle'; // idle | driving | finished
  let currentSpeed = 0;
  let isHoldingBrake = false;
  let isHoldingGas = false;
  let brakeHoldDuration = 0;
  let currentBrakeRatio = 0;
  let roadScroll = 0;

  // Scenario-systeem: 'door' (openslaand portier) of 'zebra' (overstekende voetganger)
  let scenarioType = 'door';
  let scenarioTriggered = false;
  let minRideTime = 0;
  let stateStartTime = 0;
  let hazardOpenedTime = 0;
  let speedAtHazard = 0;
  let firstReactionMs = null;

  // 0 = fietspad rechts, -0.55 = middenbaan, -1.1 = linkerbaan
  let playerLaneOffset = 0;
  let targetLaneOffset = 0;
  let hasSwerved = false;

  let parkedCars = [];
  let houses = [];
  let streetTrees = [];
  let raindrops = [];
  let targetCarIndex = -1;
  let doorOpenAngle = 0;

  // Zebrapad & Voetganger
  let zebra = {
    active: false,
    dist: 120,
    pedX: 1.35, // 1.35 = rechts op stoep, 0.45 = fietspad, -0.4 = rijbaan
    pedWalkPhase: 0,
    pedColor: '#0284c7',
    crossed: false
  };

  // Drukker verkeer: meerdere inhalers en tegenliggers
  let rearCars = [];
  let oncomingCars = [];

  let lastFrameTime = 0;
  let crashType = '';
  let impactSpeed = 0;
  let hornVisualTimer = 0;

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
    for (let i = 0; i < 75; i++) {
      raindrops.push({
        x: Math.random(),
        y: Math.random(),
        len: 12 + Math.random() * 14,
        speed: 1.6 + Math.random() * 0.9
      });
    }
  }

  function initWorld() {
    parkedCars = [];
    houses = [];
    streetTrees = [];
    targetCarIndex = -1;
    doorOpenAngle = 0;

    const carPalette = [
      { body: '#f8fafc', roof: '#cbd5e1', trim: '#334155' },
      { body: '#334155', roof: '#1e293b', trim: '#0f172a' },
      { body: '#0284c7', roof: '#0369a1', trim: '#0c4a6e' },
      { body: '#475569', roof: '#334155', trim: '#1e293b' },
      { body: '#1e293b', roof: '#0f172a', trim: '#020617' },
      { body: '#991b1b', roof: '#7f1d1d', trim: '#450a0a' }
    ];
    const brickColors = ['#9a3412', '#7c2d12', '#b45309', '#78350f', '#881337'];

    // Geparkeerde auto's met elk hun eigen vaste parkeervak (staan 100% stil op de weg)
    for (let i = 0; i < 12; i++) {
      const pal = carPalette[i % carPalette.length];
      parkedCars.push({
        dist: 10 + i * 11.5,
        body: pal.body,
        roof: pal.roof,
        trim: pal.trim,
        hintActive: false
      });
    }

    for (let i = 0; i < 12; i++) {
      houses.push({
        dist: 6 + i * 10,
        brick: brickColors[i % brickColors.length],
        hasChimney: i % 3 === 0,
        litWindow: i % 2 === 1
      });
      streetTrees.push({
        dist: 9 + i * 15
      });
    }

    // Drukker verkeer: 3 inhalende auto's achter elkaar & 3 tegenliggers
    rearCars = [
      { dist: 14, speedMs: 13.8, honked: false, braking: false, color: '#dc2626' },
      { dist: 38, speedMs: 13.8, honked: false, braking: false, color: '#1d4ed8' },
      { dist: 64, speedMs: 13.8, honked: false, braking: false, color: '#334155' }
    ];

    oncomingCars = [
      { dist: 42, speedMs: 13.8, braking: false, color: '#1e293b' },
      { dist: 86, speedMs: 13.8, braking: false, color: '#475569' },
      { dist: 128, speedMs: 13.8, braking: false, color: '#0f172a' }
    ];

    scenarioType = Math.random() < 0.5 ? 'door' : 'zebra';
    scenarioTriggered = false;
    zebra = {
      active: false,
      dist: 140,
      pedX: 1.32,
      pedWalkPhase: 0,
      pedColor: '#0284c7',
      crossed: false
    };

    initRain();
  }
    /* BrakeZone Cockpit v6.0 – Deel 2/7 */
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
    minRideTime = 3500 + Math.random() * 4500; // minimaal 3,5 tot 8 sec rijden voordat scenario start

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
      if (scenarioTriggered && firstReactionMs === null) {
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
      if (scenarioTriggered && firstReactionMs === null) {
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
        if (scenarioTriggered && firstReactionMs === null) {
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
    /* BrakeZone Cockpit v6.0 – Deel 3/7 */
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
      if (scenarioType === 'zebra') {
        title.innerText = '✅ NETJES GESTOPT VOOR HET ZEBRAPAD!';
        sub.innerText = 'Je zag het zebrapad en de remmende auto\'s op tijd aankomen op ' + selectedWeather.toLowerCase() + '.';
      } else {
        title.innerText = hasSwerved ? '✅ VEILIG ONTWEKEN EN DOORGEREDEN!' : '✅ OP TIJD GEREMD EN VEILIG!';
        sub.innerText = 'Uitstekend geanticipeerd en gereageerd op ' + selectedWeather.toLowerCase() + '!';
      }
      ghostBox.style.display = 'none';
    }

    const shareUrl = 'https://helmcheck.nl';
    const shareText = impactSpeed > 0
      ? '🚨 *BrakeZone Verkeerssimulator*\n\nIk reed op een *' + selectedBikeName + '* (' + selectedWeather + '), maar ging onderuit (' + title.innerText + ')!\n\nTest jouw reactie & spiegelcheck:\n' + shareUrl
      : '🚲 *BrakeZone Verkeerssimulator*\n\nIk stopte op tijd in druk stadsverkeer op een *' + selectedBikeName + '* (' + selectedWeather + ')!\n\nTest het zelf:\n' + shareUrl;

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
    /* BrakeZone Cockpit v6.0 – Deel 4/7 */
  function drawCloud(x, y, scale) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.arc(x, y, 16 * scale, 0, Math.PI * 2);
    ctx.arc(x + 14 * scale, y - 5 * scale, 21 * scale, 0, Math.PI * 2);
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
      const vib = (currentSpeed / 38) * (isHoldingBrake ? 1.6 : 0.55);
      ctx.translate((Math.random() - 0.5) * vib, (Math.random() - 0.5) * vib);
    }

    const w = rect.width;
    const h = rect.height;
    const isWet = selectedWeather.includes('Nat');

    // Lucht & Wolken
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
    const eyeY = h - 50;
    const maxView = 72;

    // Horizon bomenrij
    ctx.fillStyle = isWet ? '#0f3d22' : '#15803d';
    for (let tx = 0; tx < w; tx += 22) {
      const th = 10 + ((tx * 7) % 12);
      ctx.beginPath();
      ctx.arc(tx + 10, horizonY - 2, th, 0, Math.PI * 2);
      ctx.fill();
    }

    // Weiland links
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

    // Houten weidehekwerk links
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

    // Parkeerstrook (klinkers)
    ctx.fillStyle = isWet ? '#334155' : '#64748b';
    ctx.beginPath();
    ctx.moveTo(centerX + topHalfW * 0.72, horizonY);
    ctx.lineTo(centerX + topHalfW * 1.18, horizonY);
    ctx.lineTo(centerX + bottomHalfW * 1.18, h);
    ctx.lineTo(centerX + bottomHalfW * 0.72, h);
    ctx.closePath();
    ctx.fill();

    // Doorgetrokken kantlijnen & middenstrepen (zonder bewegende parkeervaklijnen!)
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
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
    }

    // Zebrapad over de gehele breedte (rijbaan + fietspad) wanneer actief
    if (zebra.active && zebra.dist > -6 && zebra.dist < maxView) {
      const norm = 1 - zebra.dist / maxView;
      const p = norm * norm;
      const zY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const stripeH = 6 + p * 22;
      const leftEdge = centerX - halfW * 0.96;
      const rightEdge = centerX + halfW * 0.70;
      const totalW = rightEdge - leftEdge;

      ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.45 + p * 0.5) + ')';
      const stripes = 8;
      const step = totalW / stripes;
      for (let s = 0; s < stripes; s++) {
        ctx.fillRect(leftEdge + s * step + step * 0.15, zY - stripeH * 0.5, step * 0.65, stripeH);
      }
    }

    // Verhoogde trottoirband, stoep & voortuintjes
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
        /* BrakeZone Cockpit v6.0 – Deel 5/7 */
    // Bomen langs de stoep (met stam, schaduw en volle kruin)
    for (let i = streetTrees.length - 1; i >= 0; i--) {
      const tr = streetTrees[i];
      if (tr.dist < -5 || tr.dist > maxView) continue;
      const norm = 1 - tr.dist / maxView;
      const p = norm * norm;
      const baseY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const treeX = centerX + halfW * 1.38;
      const trunkH = 18 + p * 75;
      const crownR = 12 + p * 44;

      ctx.fillStyle = 'rgba(2, 6, 23, 0.25)';
      ctx.beginPath();
      ctx.ellipse(treeX, baseY, crownR * 0.7, 2 + p * 5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#451a03';
      ctx.fillRect(treeX - (1.5 + p * 4), baseY - trunkH, 3 + p * 8, trunkH);

      ctx.fillStyle = isWet ? '#14532d' : '#15803d';
      ctx.beginPath();
      ctx.arc(treeX, baseY - trunkH - crownR * 0.4, crownR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isWet ? '#166534' : '#22c55e';
      ctx.beginPath();
      ctx.arc(treeX - crownR * 0.25, baseY - trunkH - crownR * 0.55, crownR * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }

    // Nederlandse bakstenen rijtjeshuizen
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

    // Geparkeerde auto's MET vaste parkeervaklijnen (staan 100% stil op de straat)
    for (let i = parkedCars.length - 1; i >= 0; i--) {
      const car = parkedCars[i];
      if (car.dist < -5 || car.dist > maxView) continue;
      // Bij actief zebrapad geen geparkeerde auto pal op het zebrapad tekenen
      if (zebra.active && Math.abs(car.dist - zebra.dist) < 9) continue;

      const norm = 1 - car.dist / maxView;
      const p = norm * norm;
      const carBaseY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const bayLeftX = centerX + halfW * 0.74;
      const carW = halfW * 0.42;
      const carH = 13 + p * 50;

      // Vaste witte parkeervak-lijn achter deze auto
      ctx.fillStyle = 'rgba(255,255,255,' + (0.25 + p * 0.65) + ')';
      ctx.fillRect(centerX + halfW * 0.72, carBaseY + 1, halfW * 0.46, 1.5 + p * 2.5);

      // Schaduw & banden
      ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
      ctx.fillRect(bayLeftX - 2, carBaseY - 2, carW + 4, 4);
      ctx.fillStyle = '#090d16';
      ctx.fillRect(bayLeftX + carW * 0.08, carBaseY - 4, carW * 0.18, 5);
      ctx.fillRect(bayLeftX + carW * 0.74, carBaseY - 4, carW * 0.18, 5);

      // Onderbouw + cabine + metallic dakglans
      ctx.fillStyle = car.body;
      ctx.beginPath();
      ctx.roundRect(bayLeftX, carBaseY - carH * 0.58, carW, carH * 0.55, 3 + p * 4);
      ctx.fill();

      ctx.fillStyle = car.roof;
      ctx.beginPath();
      ctx.roundRect(bayLeftX + carW * 0.12, carBaseY - carH, carW * 0.76, carH * 0.46, 3 + p * 5);
      ctx.fill();

      // Achterruit & buitenspiegel
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(bayLeftX + carW * 0.18, carBaseY - carH * 0.92, carW * 0.64, carH * 0.34, 2 + p * 2);
      ctx.fill();
      ctx.fillStyle = car.body;
      ctx.fillRect(bayLeftX - carW * 0.08, carBaseY - carH * 0.62, carW * 0.08, carH * 0.1);

      // Bumper & gele kentekenplaat
      ctx.fillStyle = car.trim;
      ctx.fillRect(bayLeftX + carW * 0.04, carBaseY - carH * 0.16, carW * 0.92, carH * 0.12);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(bayLeftX + carW * 0.36, carBaseY - carH * 0.28, carW * 0.28, carH * 0.09);

      // Achterlichten
      ctx.fillStyle = car.hintActive ? '#ff2a2a' : '#991b1b';
      ctx.fillRect(bayLeftX + carW * 0.06, carBaseY - carH * 0.48, carW * 0.18, carH * 0.12);
      ctx.fillRect(bayLeftX + carW * 0.76, carBaseY - carH * 0.48, carW * 0.18, carH * 0.12);

      // Openzwaaiend autoportier + bestuurder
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
    /* BrakeZone Cockpit v6.0 – Deel 6/7 */
    // Overstekende voetganger op het zebrapad
    if (zebra.active && zebra.dist > -6 && zebra.dist < maxView) {
      const norm = 1 - zebra.dist / maxView;
      const p = norm * norm;
      const zY = horizonY + (eyeY - horizonY) * p;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
      const pedScreenX = centerX + halfW * zebra.pedX;
      const pedH = 14 + p * 44;
      const stride = Math.sin(zebra.pedWalkPhase) * (2 + p * 6);

      // Schaduw
      ctx.fillStyle = 'rgba(2, 6, 23, 0.4)';
      ctx.beginPath();
      ctx.ellipse(pedScreenX, zY, 3 + p * 7, 1.5 + p * 2.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Benen (bewegend)
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.8 + p * 3.5;
      ctx.beginPath();
      ctx.moveTo(pedScreenX, zY - pedH * 0.42);
      ctx.lineTo(pedScreenX - stride, zY);
      ctx.moveTo(pedScreenX, zY - pedH * 0.42);
      ctx.lineTo(pedScreenX + stride, zY);
      ctx.stroke();

      // Jas / bovenlichaam
      ctx.fillStyle = zebra.pedColor;
      ctx.beginPath();
      ctx.roundRect(pedScreenX - (2.5 + p * 6), zY - pedH * 0.78, 5 + p * 12, pedH * 0.4, 2 + p * 3);
      ctx.fill();

      // Hoofd
      ctx.fillStyle = '#fed7aa';
      ctx.beginPath();
      ctx.arc(pedScreenX, zY - pedH * 0.88, 2.2 + p * 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Meerdere tegenliggers op de linker 50 km/u rijbaan
    oncomingCars.forEach(oc => {
      if (oc.dist > -12 && oc.dist < maxView) {
        const norm = 1 - oc.dist / maxView;
        const p = Math.max(0, norm * norm);
        const ocY = horizonY + (eyeY - horizonY) * p;
        const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
        const ocW = halfW * 0.46;
        const ocH = 14 + p * 52;
        const ocX = centerX - halfW * 0.92;

        ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
        ctx.fillRect(ocX - 2, ocY - 2, ocW + 4, 4);

        ctx.fillStyle = oc.color;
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
    });

    // Meerdere inhalende auto's vanuit linksachter
    rearCars.forEach(rc => {
      if (rc.dist <= 2 && rc.dist > -maxView) {
        const fwdDist = -rc.dist;
        const norm = 1 - fwdDist / maxView;
        const p = Math.max(0, Math.min(1.15, norm * norm));
        const rcY = horizonY + (eyeY - horizonY) * p;
        const halfW = topHalfW + (bottomHalfW - topHalfW) * p;
        const rcW = halfW * 0.44;
        const rcH = 14 + p * 52;
        const rcX = centerX - halfW * 0.32;

        ctx.fillStyle = rc.color;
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

        ctx.fillStyle = rc.braking ? '#ff1e1e' : '#991b1b';
        ctx.fillRect(rcX + rcW * 0.08, rcY - rcH * 0.45, rcW * 0.2, rcH * 0.12);
        ctx.fillRect(rcX + rcW * 0.72, rcY - rcH * 0.45, rcW * 0.2, rcH * 0.12);
      }
    });

    // Regen bij nat wegdek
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

    // First-Person Fatbike Stuur & Cockpit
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
      ctx.fillStyle = currentBrakeRatio > 0.75 ? '#ef4444' : '#f59e0b';
      ctx.fillRect(barCenterX - 32, barY - 11, 64 * Math.min(1, currentBrakeRatio), 5);
    }
    /* BrakeZone Cockpit v6.0 – Deel 7A */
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

      ctx.fillStyle = closestRear.color;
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
      ctx.fillText('Portier rechts of overstekende voetganger!', w * 0.5, h * 0.38 + 22);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('Sleep met je vinger over dit scherm', w * 0.5, h * 0.38 + 50);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '12px sans-serif';
      ctx.fillText('of gebruik pijltjestoetsen (⬆️ ⬇️ ⬅️ ➡️)', w * 0.5, h * 0.38 + 70);
    }

    ctx.restore();
  }
    /* BrakeZone Cockpit v6.0 – Deel 7B (Slot) */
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

      parkedCars.forEach((c, idx) => {
        c.dist -= vMs * dt;
        if (c.dist < -8 && idx !== targetCarIndex) {
          let maxD = 0;
          parkedCars.forEach(other => { if (other.dist > maxD) maxD = other.dist; });
          c.dist = Math.max(115, maxD + 11.5);
          c.hintActive = false;
        }
      });

      houses.forEach(hs => {
        hs.dist -= vMs * dt;
        if (hs.dist < -8) hs.dist += 120;
      });

      streetTrees.forEach(tr => {
        tr.dist -= vMs * dt;
        if (tr.dist < -8) tr.dist += 180;
      });

      const elapsed = now - stateStartTime;
      if (!scenarioTriggered && elapsed >= minRideTime) {
        if (scenarioType === 'door' && !hasSwerved && playerLaneOffset > -0.15) {
          let candidate = -1;
          parkedCars.forEach((c, idx) => {
            if (c.dist >= 9.5 && c.dist <= 13.5) candidate = idx;
          });
          if (candidate !== -1) {
            targetCarIndex = candidate;
            parkedCars[targetCarIndex].hintActive = true;
            scenarioTriggered = true;
            hazardOpenedTime = now;
            speedAtHazard = currentSpeed;
          }
        } else if (scenarioType === 'zebra') {
          zebra.active = true;
          zebra.dist = 36;
          zebra.pedX = 1.32;
          zebra.crossed = false;
          scenarioTriggered = true;
          hazardOpenedTime = now;
          speedAtHazard = currentSpeed;
        }
      }

      if (zebra.active) {
        zebra.dist -= vMs * dt;
        if (zebra.dist < 34 && !zebra.crossed) {
          zebra.pedWalkPhase += 9 * dt;
          zebra.pedX -= 0.42 * dt;
          if (zebra.pedX < -0.95) zebra.crossed = true;
        }
      }

      oncomingCars.forEach(oc => {
        const distToZebra = zebra.active ? (zebra.dist - oc.dist) : 999;
        if (zebra.active && !zebra.crossed && distToZebra > 2 && distToZebra < 20) {
          oc.braking = true;
          oc.speedMs = Math.max(0, oc.speedMs - 8.5 * dt);
        } else {
          oc.braking = false;
          oc.speedMs += (13.8 - oc.speedMs) * 2.5 * dt;
        }
        oc.dist -= (oc.speedMs + vMs) * dt;
        if (oc.dist < -12) oc.dist = 95 + Math.random() * 35;
      });

      rearCars.forEach(rc => {
        const distToZebra = zebra.active ? (zebra.dist - rc.dist) : 999;
        if (zebra.active && !zebra.crossed && distToZebra > 2 && distToZebra < 22) {
          rc.braking = true;
          rc.speedMs = Math.max(0, rc.speedMs - 8.5 * dt);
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

      if (scenarioTriggered && scenarioType === 'door' && state === 'driving' && targetCarIndex !== -1) {
        doorOpenAngle = Math.min(1, doorOpenAngle + 7.5 * dt);
        const targetCar = parkedCars[targetCarIndex];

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

      if (scenarioTriggered && scenarioType === 'zebra' && state === 'driving') {
        const playerCycleX = 0.47 + playerLaneOffset * 0.72;
        const pedOnPlayerPath = Math.abs(zebra.pedX - playerCycleX) < 0.35;

        if (zebra.dist <= 1.4 && zebra.dist >= -1.2 && pedOnPlayerPath && currentSpeed > 2.5) {
          crashType = 'pedestrian';
          impactSpeed = Math.round(currentSpeed);
          currentSpeed = 0;
          state = 'finished';
          showResults();
        } else if (zebra.dist < -2.5 || (isHoldingBrake && currentSpeed <= 0.4 && zebra.dist > 1.0 && zebra.dist < 18)) {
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
