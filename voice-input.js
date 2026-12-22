// Talk to the Agent: tap the mic, speak, and it sends when you stop.
// Two ways to hear you:
//   1. The browser's own speech recognition, with words appearing as you speak.
//   2. A recording that Gemini writes down (your key). iPhone apps on the Home Screen need this one:
//      Apple only lets speech recognition work inside Safari itself.
const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition;
const canRecord = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
const isHomeScreenIphoneApp = navigator.standalone === true;
export const canListen = Boolean(SpeechRecognitionClass) || canRecord;

let mustRecord = isHomeScreenIphoneApp || !SpeechRecognitionClass; // also turned on when the browser refuses recognition
let stopCurrent = null;
export const isListening = () => Boolean(stopCurrent);
export function stopListening() { stopCurrent?.(); }

// onWords(text) fires as words arrive. onWriting() when a recording is being written down.
// onEnd(errorText) when it's over for any reason. writeDownSpeech(wavBase64) turns a recording into words.
export function startListening({ onWords, onWriting, onEnd, writeDownSpeech }) {
  const finish = (errorText = "") => { stopCurrent = null; onEnd(errorText); };
  const record = () => recordAndWriteDown({ onWords, onWriting, writeDownSpeech }).then(() => finish(), (error) => finish(describeMicError(error)));
  if (mustRecord && canRecord) { record(); return; }
  recognize(onWords, (errorName) => {
    const isRefused = ["service-not-allowed", "language-not-supported", "audio-capture"].includes(errorName);
    if (isRefused && canRecord) { mustRecord = true; record(); } else finish(errorName === "not-allowed" ? describeMicError({ name: "NotAllowedError" }) : "");
  });
}

function describeMicError(error) {
  if (error.name === "NotAllowedError") return "The microphone is off for this app. Turn it on in the phone's settings.";
  return error.name === "NotFoundError" ? "I can't find a microphone." : error.message || "I couldn't hear that.";
}

function recognize(onWords, onDone) {
  const recognition = new SpeechRecognitionClass();
  let errorName = "";
  recognition.lang = navigator.language || "en-US";
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.onresult = (event) => onWords([...event.results].map((result) => result[0].transcript).join(" ").trim());
  recognition.onerror = (event) => { errorName = event.error; };
  recognition.onend = () => onDone(errorName);
  stopCurrent = () => recognition.stop();
  recognition.start();
}


// ============================================================
// Recording
// ============================================================

const MOST_SECONDS = 60;
const QUIET_SECONDS_TO_STOP = 1.8;    // this long without a voice, after you spoke, means you're done
const SECONDS_TO_START_TALKING = 8;
const SPEECH_SAMPLE_RATE = 16000;     // plenty for a voice, and a small file

async function recordAndWriteDown({ onWords, onWriting, writeDownSpeech }) {
  const audioContext = new (window.AudioContext || window.webkitAudioContext)(); // made inside the tap, or iPhone keeps it silent
  let wasStopped = false;
  stopCurrent = () => { wasStopped = true; };
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (wasStopped) return;
    await audioContext.resume();
    const { recording, didSpeak } = await recordUntilQuiet(stream, audioContext);
    if (!didSpeak) return;
    stream.getTracks().forEach((track) => track.stop());
    onWriting();
    const words = await writeDownSpeech(await makeWavBase64(recording, audioContext));
    if (words) onWords(words);
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
    audioContext.close();
  }
}

// Resolves with the recording when you go quiet, tap the mic again, or a minute is up.
function recordUntilQuiet(stream, audioContext) {
  return new Promise((resolve, reject) => {
    const recorder = new MediaRecorder(stream);
    const pieces = [];
    const loudnessMeter = audioContext.createAnalyser();
    audioContext.createMediaStreamSource(stream).connect(loudnessMeter);
    const waveform = new Uint8Array(loudnessMeter.fftSize);
    const startTime = performance.now();
    let lastVoiceTime = null;
    let isMeterWorking = false; // if the meter stays dead, only your tap (or the minute) stops the recording
    const recentLoudness = [];  // the quietest of the last 3 seconds is the room itself (a gym is never silent)

    const checkLoudness = () => {
      loudnessMeter.getByteTimeDomainData(waveform);
      const loudness = Math.sqrt(waveform.reduce((sum, sample) => sum + (sample - 128) ** 2, 0) / waveform.length);
      if (loudness > 0) isMeterWorking = true;
      recentLoudness.push(loudness);
      if (recentLoudness.length > 50) recentLoudness.shift();
      const roomNoise = Math.min(...recentLoudness);
      const now = performance.now();
      if (loudness > Math.max(roomNoise * 2.2, 2.5)) lastVoiceTime = now;
      const secondsSince = (time) => (now - time) / 1000;
      const isDoneTalking = lastVoiceTime ? secondsSince(lastVoiceTime) > QUIET_SECONDS_TO_STOP : secondsSince(startTime) > SECONDS_TO_START_TALKING;
      if ((isDoneTalking && isMeterWorking) || secondsSince(startTime) > MOST_SECONDS) stop();
    };
    const timer = setInterval(checkLoudness, 60);
    let wasTapped = false;
    const stop = () => { clearInterval(timer); if (recorder.state !== "inactive") recorder.stop(); };
    stopCurrent = () => { wasTapped = true; stop(); };

    recorder.ondataavailable = (event) => pieces.push(event.data);
    recorder.onerror = () => { stop(); reject(new Error("The recording stopped. Try again.")); };
    recorder.onstop = () => resolve({ recording: new Blob(pieces, { type: recorder.mimeType }), didSpeak: Boolean(lastVoiceTime) || wasTapped || !isMeterWorking });
    recorder.start();
  });
}

// iPhone records mp4, others webm. Gemini surely reads WAV, so the sound is turned into a small one.
async function makeWavBase64(recording, audioContext) {
  const decoded = await audioContext.decodeAudioData(await recording.arrayBuffer());
  const smaller = new OfflineAudioContext(1, Math.ceil(decoded.duration * SPEECH_SAMPLE_RATE), SPEECH_SAMPLE_RATE);
  const source = smaller.createBufferSource();
  source.buffer = decoded;
  source.connect(smaller.destination);
  source.start();
  const samples = (await smaller.startRendering()).getChannelData(0);

  const bytesOfSound = samples.length * 2;
  const wav = new DataView(new ArrayBuffer(44 + bytesOfSound));
  const writeText = (position, text) => [...text].forEach((letter, index) => wav.setUint8(position + index, letter.charCodeAt(0)));
  writeText(0, "RIFF"); wav.setUint32(4, 36 + bytesOfSound, true); writeText(8, "WAVEfmt ");
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); // plain sound, one channel
  wav.setUint32(24, SPEECH_SAMPLE_RATE, true); wav.setUint32(28, SPEECH_SAMPLE_RATE * 2, true);
  wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); writeText(36, "data"); wav.setUint32(40, bytesOfSound, true);
  samples.forEach((sample, index) => wav.setInt16(44 + index * 2, Math.max(-1, Math.min(1, sample)) * 32767, true));

  return readAsBase64(new Blob([wav.buffer], { type: "audio/wav" }));
}

function readAsBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("I couldn't read the recording."));
    reader.readAsDataURL(blob);
  });
}
