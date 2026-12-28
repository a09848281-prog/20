"use strict";

(() => {
  const MAX_FREQUENCY = 22000;
  const MAX_GAIN = 0.12;
  const MIN_SCAN_FREQUENCY = 80;
  const FFT_SIZE = 32768;
  const $ = (id) => document.getElementById(id);

  const state = {
    context: null, micStream: null, micTrack: null, micSource: null,
    analyser: null, oscillator: null, outputGain: null, timeDomain: null,
    playing: false, scanning: false, scanCancelled: false,
    animationFrame: 0, baseline: null, baselineNoise: null,
    scanResults: [], lastReport: null, liveDb: null
  };

  const ui = {
    frequencyRange: $("frequencyRange"), frequencyInput: $("frequencyInput"),
    frequencyValue: $("frequencyValue"), volumeRange: $("volumeRange"),
    volumeValue: $("volumeValue"), waveform: $("waveform"), bandLabel: $("bandLabel"),
    playButton: $("playButton"), stopButton: $("stopButton"), outputStatus: $("outputStatus"),
    outputRate: $("outputRate"), micStartButton: $("micStartButton"),
    micStopButton: $("micStopButton"), scanButton: $("scanButton"),
    scanStopButton: $("scanStopButton"), micStatus: $("micStatus"),
    scanProgressBar: $("scanProgressBar"), scanMessage: $("scanMessage"),
    liveCanvas: $("liveCanvas"), responseCanvas: $("responseCanvas"),
    exportJson: $("exportJson"), exportCsv: $("exportCsv")
  };

  function toast(message) {
    const element = $("toast");
    element.textContent = message;
    element.classList.add("show");
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => element.classList.remove("show"), 2800);
  }

  function setTab(name) {
    document.querySelectorAll(".tab").forEach((button) => {
      const selected = button.dataset.tab === name;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-selected", String(selected));
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      const selected = panel.id === "panel-" + name;
      panel.hidden = !selected;
      panel.classList.toggle("active", selected);
    });
    if (name === "analyzer") {
      drawResponse();
      if (state.analyser && !state.animationFrame) drawLive();
    }
  }

  document.querySelectorAll(".tab").forEach((button) => {
    button.addEventListener("click", () => setTab(button.dataset.tab));
  });

  function getFrequency() {
    const value = Number(ui.frequencyRange.value);
    return Number.isFinite(value) ? Math.max(0, Math.min(MAX_FREQUENCY, value)) : 0;
  }

  function setFrequency(value) {
    const numeric = Number(value);
    const safe = Number.isFinite(numeric) ? Math.max(0, Math.min(MAX_FREQUENCY, Math.round(numeric))) : 0;
    ui.frequencyRange.value = String(safe);
    ui.frequencyInput.value = String(safe);
    ui.frequencyValue.textContent = safe.toLocaleString("ja-JP");
    ui.bandLabel.textContent = safe === 0 ? "無音 / DC" : safe < 250 ? "低周波帯域" : safe < 2000 ? "中低周波帯域" : safe < 8000 ? "中高周波帯域" : safe < 18000 ? "高周波帯域" : "超高周波領域";
    if (state.oscillator && state.playing && !state.scanning) {
      if (safe > 0) {
        state.oscillator.frequency.setTargetAtTime(safe, state.context.currentTime, 0.015);
        setOutputGain();
      } else if (state.outputGain) {
        state.outputGain.gain.setTargetAtTime(0, state.context.currentTime, 0.01);
      }
    }
  }

  ui.frequencyRange.addEventListener("input", () => setFrequency(ui.frequencyRange.value));
  ui.frequencyInput.addEventListener("change", () => setFrequency(ui.frequencyInput.value));
  ui.volumeRange.addEventListener("input", () => {
    ui.volumeValue.textContent = ui.volumeRange.value + "%";
    if (state.outputGain && state.playing) setOutputGain();
  });
  ui.waveform.addEventListener("change", () => {
    if (state.oscillator && state.playing) state.oscillator.type = ui.waveform.value;
  });
  setFrequency(1000);
  ui.volumeValue.textContent = ui.volumeRange.value + "%";

  async function getAudioContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("このブラウザはWeb Audio APIに対応していません。");
    if (!state.context || state.context.state === "closed") {
      try { state.context = new AudioContextClass({ latencyHint: "interactive" }); }
      catch (_) { state.context = new AudioContextClass(); }
      ui.outputRate.textContent = state.context.sampleRate.toLocaleString("ja-JP") + " Hz";
    }
    if (state.context.state === "suspended") {
      try { await state.context.resume(); }
      catch (_) { throw new Error("音声を開始できません。画面をタップしてからもう一度お試しください。"); }
    }
    return state.context;
  }

  function setOutputGain() {
    if (!state.outputGain || !state.context) return;
    const userPercent = Number(ui.volumeRange.value) / 100;
    state.outputGain.gain.setTargetAtTime(MAX_GAIN * userPercent, state.context.currentTime, 0.03);
  }

  function stopOutput() {
    if (state.oscillator) {
      try { state.oscillator.stop(); } catch (_) {}
      try { state.oscillator.disconnect(); } catch (_) {}
    }
    if (state.outputGain) {
      try { state.outputGain.disconnect(); } catch (_) {}
    }
    state.oscillator = null;
    state.outputGain = null;
    state.playing = false;
    ui.playButton.disabled = state.scanning;
    ui.stopButton.disabled = true;
    ui.outputStatus.classList.remove("on");
    ui.outputStatus.innerHTML = "<i></i> STOPPED";
  }

  async function startOutput(frequencyOverride) {
    if (state.scanning) { toast("スキャン中は手動再生できません。"); return; }
    try {
      const context = await getAudioContext();
      stopOutput();
      const frequency = frequencyOverride === undefined ? getFrequency() : frequencyOverride;
      if (frequency <= 0) { toast("0 Hzは無音です。音を出すには1 Hz以上を指定してください。"); return; }
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = ui.waveform.value;
      oscillator.frequency.setValueAtTime(frequency, context.currentTime);
      gain.gain.setValueAtTime(0, context.currentTime);
      oscillator.connect(gain);
      gain.connect(context.destination);
      state.oscillator = oscillator;
      state.outputGain = gain;
      state.playing = true;
      oscillator.start();
      setOutputGain();
      ui.playButton.disabled = true;
      ui.stopButton.disabled = false;
      ui.outputStatus.classList.add("on");
      ui.outputStatus.innerHTML = "<i></i> PLAYING";
      if (frequency >= 16000) toast("高周波は端末スピーカーや聴力によって聞こえない場合があります。動作確認は1,000 Hz前後がおすすめです。");
    } catch (error) {
      toast(error.message || "音声出力を開始できませんでした。");
      stopOutput();
    }
  }

  ui.playButton.addEventListener("click", () => startOutput());
  ui.stopButton.addEventListener("click", stopOutput);

  function setMicStatus(enabled) {
    ui.micStatus.classList.toggle("on", enabled);
    ui.micStatus.innerHTML = enabled ? "<i></i> MIC ACTIVE" : "<i></i> MIC OFF";
    ui.micStartButton.disabled = enabled;
    ui.micStopButton.disabled = !enabled;
    ui.scanButton.disabled = !enabled || state.scanning;
  }

  function rmsToDb(rms) {
    return rms > 0 ? 20 * Math.log10(rms) : -120;
  }

  function renderSettings(settings) {
    const show = (value) => value === undefined ? "不明 / 非対応" : (value ? "有効" : "無効");
    $("noiseSuppression").textContent = show(settings.noiseSuppression);
    $("echoCancellation").textContent = show(settings.echoCancellation);
    $("autoGain").textContent = show(settings.autoGainControl);
    $("deviceLabel").textContent = state.micTrack.label || "マイク";
    $("channelCount").textContent = settings.channelCount ? String(settings.channelCount) : "--";
  }

  function describeMicError(error) {
    const name = error && error.name ? error.name : "UnknownError";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") return "マイクの使用が拒否されました。iPadの「設定 → Safari → マイク」と、Safariのサイト設定でこのサイトのマイクを許可してください。";
    if (name === "NotFoundError" || name === "DevicesNotFoundError") return "利用できるマイクが見つかりません。マイク付き端末で開いてください。";
    if (name === "NotReadableError" || name === "TrackStartError") return "マイクを開けません。他のアプリがマイクを使用中でないか確認してから再試行してください。";
    if (name === "SecurityError" || !window.isSecureContext) return "マイクにはHTTPS接続が必要です。GitHub Pagesの https:// のURLから開いてください。";
    if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") return "この端末が対応していないマイク設定が指定されました。設定を標準に戻して再試行してください。";
    return "マイクを開始できませんでした（" + name + "）。" + (error && error.message ? " 詳細: " + error.message : "");
  }

  async function startMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const message = "このブラウザではマイクを使えません。HTTPSのSafariまたは対応ブラウザで開いてください。";
      ui.scanMessage.textContent = message;
      toast(message);
      return;
    }
    let stream = null;
    try {
      // getUserMediaを最初に呼び、タップ操作の許可状態を失わないようにする。
      const mediaPromise = navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const contextPromise = getAudioContext();
      const results = await Promise.allSettled([mediaPromise, contextPromise]);
      if (results[0].status !== "fulfilled") throw results[0].reason;
      stream = results[0].value;
      if (results[1].status !== "fulfilled") {
        stream.getTracks().forEach((track) => track.stop());
        throw results[1].reason;
      }
      const context = results[1].value;
      state.micStream = stream;
      state.micTrack = stream.getAudioTracks()[0];
      if (!state.micTrack) throw new Error("マイクトラックを取得できませんでした。");
      if (typeof state.micTrack.applyConstraints === "function") {
        try {
          await state.micTrack.applyConstraints({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });
        } catch (_) {}
      }

      state.micSource = context.createMediaStreamSource(stream);
      state.analyser = context.createAnalyser();
      state.analyser.fftSize = FFT_SIZE;
      state.analyser.smoothingTimeConstant = 0.15;
      state.analyser.minDecibels = -110;
      state.analyser.maxDecibels = -5;
      state.liveDb = new Float32Array(state.analyser.frequencyBinCount);
      state.timeDomain = new Float32Array(state.analyser.fftSize);
      state.micSource.connect(state.analyser);

      const settings = state.micTrack.getSettings ? state.micTrack.getSettings() : {};
      renderSettings(settings);
      $("sampleRate").textContent = context.sampleRate.toLocaleString("ja-JP") + " Hz";
      $("workletStatus").textContent = "未使用（FFT/RMS方式）";
      setMicStatus(true);
      captureBaseline();
      drawLive();
      const statusMessage = "マイクを開始しました。入力音声はこの端末内で解析されます。";
      ui.scanMessage.textContent = statusMessage;
      toast(statusMessage);
    } catch (error) {
      if (stream) stream.getTracks().forEach((track) => track.stop());
      if (state.micStream) state.micStream.getTracks().forEach((track) => track.stop());
      state.micStream = null;
      state.micTrack = null;
      if (state.micSource) { try { state.micSource.disconnect(); } catch (_) {} }
      state.micSource = null;
      state.analyser = null;
      state.liveDb = null;
      state.timeDomain = null;
      setMicStatus(false);
      const message = describeMicError(error);
      ui.scanMessage.textContent = message;
      toast(message);
    }
  }

  function captureBaseline() {
    if (!state.analyser) return;
    const data = new Float32Array(state.analyser.frequencyBinCount);
    state.analyser.getFloatFrequencyData(data);
    state.baseline = data;
    const finite = Array.from(data).filter((value) => Number.isFinite(value) && value > -115).sort((a, b) => a - b);
    state.baselineNoise = finite.length ? finite[Math.floor(finite.length * 0.6)] : -120;
    $("noiseFloor").textContent = state.baselineNoise.toFixed(1) + " dBFS*";
  }

  function stopMic() {
    stopScan();
    stopOutput();
    if (state.animationFrame) cancelAnimationFrame(state.animationFrame);
    state.animationFrame = 0;
    if (state.micSource) { try { state.micSource.disconnect(); } catch (_) {} }
    if (state.micStream) state.micStream.getTracks().forEach((track) => track.stop());
    state.micStream = null;
    state.micTrack = null;
    state.micSource = null;
    state.analyser = null;
    state.liveDb = null;
    state.timeDomain = null;
    state.baseline = null;
    $("inputLevel").textContent = "-- dBFS";
    $("noiseFloor").textContent = "未測定";
    $("sampleRate").textContent = "--";
    $("channelCount").textContent = "--";
    $("noiseSuppression").textContent = "未確認";
    $("echoCancellation").textContent = "未確認";
    $("autoGain").textContent = "未確認";
    $("deviceLabel").textContent = "許可後に表示";
    $("workletStatus").textContent = "未確認";
    setMicStatus(false);
    clearCanvas(ui.liveCanvas);
  }

  ui.micStartButton.addEventListener("click", startMic);
  ui.micStopButton.addEventListener("click", stopMic);

  function canvasContext(canvas) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return null;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.floor(rect.width * ratio));
    const height = Math.max(1, Math.floor((canvas.clientHeight || 220) * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { ctx, width: rect.width, height: canvas.clientHeight || 220 };
  }

  function clearCanvas(canvas) {
    const info = canvasContext(canvas);
    if (info) info.ctx.clearRect(0, 0, info.width, info.height);
  }

  function drawGrid(ctx, width, height, minDb, maxDb) {
    ctx.strokeStyle = "#1e334a";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#70849a";
    ctx.font = "9px sans-serif";
    for (let i = 0; i <= 4; i += 1) {
      const y = 10 + i * (height - 25) / 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.fillText(String(Math.round(maxDb - i * (maxDb - minDb) / 4)), 4, y - 3);
    }
  }

  function drawLive() {
    if (!state.analyser) return;
    state.analyser.getFloatFrequencyData(state.liveDb);
    const levels = state.liveDb;
    let peak = -120;
    for (let i = 0; i < levels.length; i += 1) if (Number.isFinite(levels[i])) peak = Math.max(peak, levels[i]);
    let sumSquares = 0;
    if (state.timeDomain) {
      state.analyser.getFloatTimeDomainData(state.timeDomain);
      for (let i = 0; i < state.timeDomain.length; i += 1) {
        const sample = state.timeDomain[i];
        sumSquares += sample * sample;
      }
    }
    const rms = state.timeDomain && state.timeDomain.length ? Math.sqrt(sumSquares / state.timeDomain.length) : 0;
    $("inputLevel").textContent = rmsToDb(rms).toFixed(1) + " dBFS";
    const info = canvasContext(ui.liveCanvas);
    if (info) {
      const { ctx, width, height } = info;
      ctx.clearRect(0, 0, width, height);
      drawGrid(ctx, width, height, -100, 0);
      const nyquist = state.context.sampleRate / 2;
      const maxFrequency = Math.min(22000, nyquist);
      ctx.beginPath();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = "#53d7e8";
      for (let x = 0; x < width; x += 1) {
        const frequency = MIN_SCAN_FREQUENCY * Math.pow(maxFrequency / MIN_SCAN_FREQUENCY, x / Math.max(1, width - 1));
        const bin = Math.min(levels.length - 1, Math.max(1, Math.round(frequency / state.context.sampleRate * FFT_SIZE)));
        const db = Number.isFinite(levels[bin]) ? levels[bin] : -110;
        const y = height - 15 - (Math.max(-100, Math.min(0, db)) + 100) / 100 * (height - 28);
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.fillStyle = "#7f94aa";
      ctx.font = "10px sans-serif";
      ctx.fillText("0", 5, 12);
      ctx.fillText("−100", 5, height - 4);
    }
    state.animationFrame = requestAnimationFrame(drawLive);
  }

  function delay(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function getMaxScanFrequency() {
    const nyquist = state.context.sampleRate / 2;
    return Math.max(MIN_SCAN_FREQUENCY, Math.min(MAX_FREQUENCY, nyquist * 0.94));
  }

  function makeLogGrid(start, end, count) {
    const values = [];
    for (let i = 0; i < count; i += 1) {
      const ratio = i / Math.max(1, count - 1);
      values.push(Math.round(start * Math.pow(end / start, ratio)));
    }
    return Array.from(new Set(values));
  }

  function levelAtFrequency(data, frequency) {
    const binWidth = state.context.sampleRate / FFT_SIZE;
    const center = Math.round(frequency / binWidth);
    let level = -120;
    for (let offset = -2; offset <= 2; offset += 1) {
      const index = center + offset;
      if (index >= 0 && index < data.length && Number.isFinite(data[index])) level = Math.max(level, data[index]);
    }
    return level;
  }

  async function measureTone(frequency, index, total) {
    if (state.scanCancelled) throw new Error("SCAN_CANCELLED");
    state.oscillator.frequency.setTargetAtTime(frequency, state.context.currentTime, 0.008);
    await delay(105);
    const readings = [];
    for (let sample = 0; sample < 3; sample += 1) {
      const data = new Float32Array(state.analyser.frequencyBinCount);
      state.analyser.getFloatFrequencyData(data);
      readings.push(levelAtFrequency(data, frequency));
      await delay(28);
    }
    const level = Math.max.apply(null, readings);
    const baseline = state.baseline ? levelAtFrequency(state.baseline, frequency) : -110;
    const delta = level - baseline;
    const detected = level > -88 && delta >= 6;
    state.scanProgressBar.style.width = Math.min(100, Math.round((index / total) * 100)) + "%";
    ui.scanMessage.textContent = "測定中: " + frequency.toLocaleString("ja-JP") + " Hz · " + index + " / " + total;
    return { frequency, levelDbfs: Number(level.toFixed(1)), baselineDbfs: Number(baseline.toFixed(1)), deltaDb: Number(delta.toFixed(1)), detected };
  }

  async function runScan() {
    if (!state.analyser || !state.context || state.scanning) return;
    state.scanning = true;
    state.scanCancelled = false;
    state.scanResults = [];
    ui.scanButton.disabled = true;
    ui.scanStopButton.disabled = false;
    ui.playButton.disabled = true;
    stopOutput();
    try {
      await state.context.resume();
      const maxFrequency = getMaxScanFrequency();
      captureBaseline();
      const oscillator = state.context.createOscillator();
      const gain = state.context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = MIN_SCAN_FREQUENCY;
      gain.gain.value = 0;
      oscillator.connect(gain);
      gain.connect(state.context.destination);
      state.oscillator = oscillator;
      state.outputGain = gain;
      state.playing = true;
      oscillator.start();
      gain.gain.setTargetAtTime(MAX_GAIN * 0.55, state.context.currentTime, 0.04);
      await delay(180);

      const coarse = makeLogGrid(MIN_SCAN_FREQUENCY, maxFrequency, 64);
      let results = [];
      for (let i = 0; i < coarse.length; i += 1) {
        if (state.scanCancelled) throw new Error("SCAN_CANCELLED");
        results.push(await measureTone(coarse[i], i + 1, coarse.length + 24));
      }

      for (let round = 0; round < 2; round += 1) {
        results.sort((a, b) => a.frequency - b.frequency);
        const additions = [];
        for (let i = 0; i < results.length - 1; i += 1) {
          const a = results[i];
          const b = results[i + 1];
          if ((a.detected !== b.detected || Math.abs(a.deltaDb - b.deltaDb) >= 9) && b.frequency - a.frequency > 4) {
            additions.push(Math.round(Math.sqrt(a.frequency * b.frequency)));
          }
        }
        const unique = Array.from(new Set(additions)).filter((freq) => !results.some((row) => row.frequency === freq)).slice(0, 12);
        if (!unique.length) break;
        for (const frequency of unique) {
          if (state.scanCancelled) throw new Error("SCAN_CANCELLED");
          results.push(await measureTone(frequency, results.length + 1, coarse.length + 24));
        }
      }

      results.sort((a, b) => a.frequency - b.frequency);
      state.scanResults = results;
      const detected = results.filter((row) => row.detected);
      $("minDetected").textContent = detected.length ? detected[0].frequency.toLocaleString("ja-JP") + " Hz" : "未検出";
      $("maxDetected").textContent = detected.length ? detected[detected.length - 1].frequency.toLocaleString("ja-JP") + " Hz" : "未検出";
      $("detectedCount").textContent = detected.length + " / " + results.length;
      state.lastReport = {
        product: "ULTRA SONIC LAB",
        createdAt: new Date().toISOString(),
        sampleRate: state.context.sampleRate,
        fftSize: FFT_SIZE,
        maxTestFrequency: maxFrequency,
        baselineNoiseDbfs: state.baselineNoise,
        method: "logarithmic coarse sweep with adaptive refinement",
        note: "Relative acoustic path test only; not a calibrated microphone specification.",
        results
      };
      await saveHistory(state.lastReport);
      ui.exportJson.disabled = false;
      ui.exportCsv.disabled = false;
      ui.scanMessage.textContent = "測定完了。この結果は現在の環境での相対検出テストです。";
      toast("自動スキャンが完了しました。");
      drawResponse();
    } catch (error) {
      ui.scanMessage.textContent = error.message === "SCAN_CANCELLED" ? "スキャンを停止しました。" : (error.message || "スキャンに失敗しました。");
      if (error.message !== "SCAN_CANCELLED") toast(ui.scanMessage.textContent);
    } finally {
      stopOutput();
      state.scanning = false;
      ui.scanButton.disabled = !state.analyser;
      ui.scanStopButton.disabled = true;
      ui.playButton.disabled = false;
      if (!state.scanCancelled) ui.scanProgressBar.style.width = "100%";
    }
  }

  function stopScan() {
    if (!state.scanning) return;
    state.scanCancelled = true;
    stopOutput();
    ui.scanStopButton.disabled = true;
  }

  ui.scanButton.addEventListener("click", runScan);
  ui.scanStopButton.addEventListener("click", stopScan);

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  ui.exportJson.addEventListener("click", () => {
    if (state.lastReport) downloadFile("ultra-sonic-lab-report.json", JSON.stringify(state.lastReport, null, 2), "application/json");
  });
  ui.exportCsv.addEventListener("click", () => {
    if (!state.lastReport) return;
    const rows = ["frequency_hz,level_dbfs,baseline_dbfs,delta_db,detected"];
    state.lastReport.results.forEach((row) => rows.push([row.frequency, row.levelDbfs, row.baselineDbfs, row.deltaDb, row.detected].join(",")));
    downloadFile("ultra-sonic-lab-results.csv", rows.join("\n"), "text/csv;charset=utf-8");
  });
  $("printReport").addEventListener("click", () => window.print());

  function saveHistory(report) {
    return new Promise((resolve) => {
      if (!("indexedDB" in window)) return resolve();
      const request = indexedDB.open("ultra-sonic-lab", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("scans")) db.createObjectStore("scans", { keyPath: "createdAt" });
      };
      request.onsuccess = () => {
        const db = request.result;
        try {
          const transaction = db.transaction("scans", "readwrite");
          transaction.objectStore("scans").put(report);
          transaction.oncomplete = () => { db.close(); resolve(); };
          transaction.onerror = () => { db.close(); resolve(); };
        } catch (_) { db.close(); resolve(); }
      };
      request.onerror = () => resolve();
    });
  }

  function drawResponse() {
    const info = canvasContext(ui.responseCanvas);
    if (!info) return;
    const { ctx, width, height } = info;
    ctx.clearRect(0, 0, width, height);
    drawGrid(ctx, width, height, -40, 20);
    const results = state.scanResults.slice().sort((a, b) => a.frequency - b.frequency);
    if (!results.length) {
      ctx.fillStyle = "#70849a";
      ctx.font = "12px sans-serif";
      ctx.fillText("スキャン結果はまだありません", 15, height / 2);
      return;
    }
    const min = results[0].frequency;
    const max = results[results.length - 1].frequency;
    ctx.beginPath();
    ctx.strokeStyle = "#6b8cff";
    ctx.lineWidth = 1.8;
    results.forEach((row, index) => {
      const x = 10 + Math.log(row.frequency / min) / Math.log(max / min || 1) * (width - 20);
      const yValue = Math.max(-40, Math.min(20, row.deltaDb));
      const y = height - 15 - (yValue + 40) / 60 * (height - 28);
      if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    results.forEach((row) => {
      const x = 10 + Math.log(row.frequency / min) / Math.log(max / min || 1) * (width - 20);
      const y = height - 15 - (Math.max(-40, Math.min(20, row.deltaDb)) + 40) / 60 * (height - 28);
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fillStyle = row.detected ? "#61dfac" : "#ff817e";
      ctx.fill();
    });
  }

  window.addEventListener("resize", () => {
    if (state.analyser) drawLive();
    drawResponse();
  });
  window.addEventListener("pagehide", () => {
    stopOutput();
    if (state.micStream) state.micStream.getTracks().forEach((track) => track.stop());
  });

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  drawResponse();
})();