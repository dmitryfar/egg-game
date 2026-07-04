import { mapVideoToStage } from './utils.js';

const CDN_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

// MediaPipe Pose landmark indices.
const NOSE = 0;
const LEFT_EYE = 2;
const RIGHT_EYE = 5;
const LEFT_EAR = 7;
const RIGHT_EAR = 8;
const LEFT_ELBOW = 13;
const RIGHT_ELBOW = 14;
const LEFT_WRIST = 15;
const RIGHT_WRIST = 16;

const VISIBILITY_THRESHOLD = 0.5;
// Head landmarks stay usable at lower confidence (e.g. the far ear in profile).
const HEAD_VISIBILITY_THRESHOLD = 0.3;

const EMPTY_HANDS = Object.freeze({
  leftWrist: null,
  rightWrist: null,
  leftElbow: null,
  rightElbow: null,
  nose: null,
  leftEye: null,
  rightEye: null,
  leftEar: null,
  rightEar: null,
});

export class PoseTracker {
  constructor() {
    /** @type {HTMLVideoElement|null} */
    this.video = null;
    this.landmarker = null;
    this._lastVideoTime = -1;
    this._lastTimestamp = 0;
    this._landmarks = null;
  }

  /**
   * Start the webcam into `videoEl` and load the MediaPipe PoseLandmarker.
   * Throws an Error with a human-readable (Russian) message on camera or
   * model failure.
   * @param {HTMLVideoElement} videoEl
   * @returns {Promise<void>}
   */
  async init(videoEl) {
    this.video = videoEl;

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: false,
      });
    } catch (err) {
      throw new Error('нет доступа к камере — разреши её в настройках браузера');
    }

    videoEl.srcObject = stream;
    await new Promise((resolve) => {
      if (videoEl.readyState >= HTMLMediaElement.HAVE_METADATA) {
        resolve();
      } else {
        videoEl.addEventListener('loadedmetadata', resolve, { once: true });
      }
    });
    try {
      await videoEl.play();
    } catch (err) {
      // Autoplay is allowed (muted + user gesture); ignore benign play() rejections.
    }

    try {
      const { FilesetResolver, PoseLandmarker } = await import(`${CDN_BASE}/vision_bundle.mjs`);
      const fileset = await FilesetResolver.forVisionTasks(`${CDN_BASE}/wasm`);
      const options = (delegate) => ({
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
      });
      try {
        this.landmarker = await PoseLandmarker.createFromOptions(fileset, options('GPU'));
      } catch (gpuErr) {
        this.landmarker = await PoseLandmarker.createFromOptions(fileset, options('CPU'));
      }
    } catch (err) {
      throw new Error('не удалось загрузить модель распознавания — проверь интернет');
    }
  }

  /**
   * Detect on the current video frame. Cheap to call every rAF: detection only
   * runs when the video advanced to a new frame, otherwise the cached result is
   * reused. Coordinates are mirrored (selfie view) and mapped to stage pixels.
   * @param {number} nowMs
   * @param {number} stageW
   * @param {number} stageH
   * @returns {{leftWrist:{x:number,y:number}|null, rightWrist:{x:number,y:number}|null,
   *            leftElbow:{x:number,y:number}|null, rightElbow:{x:number,y:number}|null}}
   */
  update(nowMs, stageW, stageH) {
    const video = this.video;
    if (
      !this.landmarker ||
      !video ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      !video.videoWidth
    ) {
      return { ...EMPTY_HANDS };
    }

    if (video.currentTime !== this._lastVideoTime) {
      this._lastVideoTime = video.currentTime;
      // VIDEO mode requires a strictly increasing integer timestamp.
      this._lastTimestamp = Math.max(this._lastTimestamp + 1, Math.round(performance.now()));
      const result = this.landmarker.detectForVideo(video, this._lastTimestamp);
      this._landmarks = (result && result.landmarks && result.landmarks[0]) || null;
    }

    const lm = this._landmarks;
    if (!lm) return { ...EMPTY_HANDS };

    const pick = (index, threshold = VISIBILITY_THRESHOLD) => {
      const p = lm[index];
      if (!p) return null;
      // Some builds omit visibility — treat undefined as visible.
      if (p.visibility !== undefined && p.visibility < threshold) return null;
      // Video is CSS-mirrored, so mirror x before mapping to stage pixels.
      return mapVideoToStage(1 - p.x, p.y, video.videoWidth, video.videoHeight, stageW, stageH);
    };

    return {
      leftWrist: pick(LEFT_WRIST),
      rightWrist: pick(RIGHT_WRIST),
      leftElbow: pick(LEFT_ELBOW),
      rightElbow: pick(RIGHT_ELBOW),
      nose: pick(NOSE, HEAD_VISIBILITY_THRESHOLD),
      leftEye: pick(LEFT_EYE, HEAD_VISIBILITY_THRESHOLD),
      rightEye: pick(RIGHT_EYE, HEAD_VISIBILITY_THRESHOLD),
      leftEar: pick(LEFT_EAR, HEAD_VISIBILITY_THRESHOLD),
      rightEar: pick(RIGHT_EAR, HEAD_VISIBILITY_THRESHOLD),
    };
  }
}
