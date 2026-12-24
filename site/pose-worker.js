let detector;
self.onmessage = async ({ data }) => {
  const { frame, ms } = data;
  try {
    if (!detector) {
      const { FilesetResolver, PoseLandmarker } =
        await import("./vendor/vision_bundle.mjs");
      const wasm = await FilesetResolver.forVisionTasks(
        new URL("vendor", location.href).href,
      );
      detector = await PoseLandmarker.createFromOptions(wasm, {
        baseOptions: {
          modelAssetPath: new URL("vendor/pose.task", location.href).href,
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        numPoses: 2,
        minPoseDetectionConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
      self.postMessage({ ready: true });
      return;
    }
    const start = performance.now();
    const result = detector.detectForVideo(frame, ms);
    self.postMessage({
      landmarks: result.landmarks,
      ms,
      width: frame.width,
      height: frame.height,
      latency: performance.now() - start,
    });
  } catch (error) {
    self.postMessage({ error: String(error.message).slice(0, 180) });
  } finally {
    frame?.close();
  }
};
