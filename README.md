# ULTRA SONIC LAB

A static, privacy-first browser audio lab for frequency generation and microphone analysis.

## Features

- Frequency generator: 0–22,000 Hz, waveform selection, slider and numeric input.
- Output gain is capped in-app at 0.03 (3% linear full-scale); playback stops automatically after 10 seconds.
- Microphone capture with best-effort requests for echo cancellation, noise suppression and automatic gain control to be disabled.
- Live FFT spectrum, input level estimate, browser-reported track settings and AudioWorklet RMS meter when supported.
- Logarithmic frequency scan with adaptive refinement around changing / rapidly changing response regions.
- JSON and CSV exports, print-to-PDF, local IndexedDB scan history and basic offline PWA cache.
- All microphone analysis is performed in the browser. No audio is uploaded.

## Important limitations

- A browser-reported setting is not proof that the operating system or hardware processing was bypassed.
- A scan measures the complete acoustic path in the current environment (speaker, room, distance, orientation, microphone, browser processing and noise). It is not a calibrated microphone specification.
- Absolute sensitivity requires a calibrated sound-pressure reference.
- The maximum usable frequency is limited by the actual sample rate (Nyquist limit), microphone hardware, speaker hardware and device audio processing.
- 0 Hz is displayed as a valid slider value but is not played as an audio tone.
- Output volume is intentionally restricted and playback has a 10-second timeout. Keep volume low and do not use near people’s ears or animals.

## Run

Serve this folder from HTTPS or localhost. Microphone access is not available on ordinary insecure HTTP origins. Open the site, choose MIC ANALYZER, and grant microphone permission.

## GitHub Pages

The repository includes a GitHub Actions Pages deployment workflow. In repository settings, set Settings → Pages → Build and deployment → Source to GitHub Actions if it is not already selected. Then push to main; the workflow will deploy the static site.

No build step or external JavaScript dependency is required.