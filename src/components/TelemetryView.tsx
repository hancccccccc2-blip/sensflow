import { useState, useRef, useEffect } from 'react';
import { GAMES, calculateCm360, convertSensitivity } from '../utils/formulas';

interface TelemetryData {
  game_id: string;
  dpi: number;
  sens: number;
  flick_count: number;
  click_count: number;
  hit_count: number;
  overshoot_count: number;
  undershoot_count: number;
  jitter_sum: number;
  
  // Professional Esports Diagnostics Dimensions
  avg_flick_time_ms: number;     // Total spawn-to-click time
  avg_reaction_time_ms: number;  // Cognitive delay (spawn to motion start)
  avg_peak_velocity: number;     // Acceleration snap peak velocity (deg/s)
  avg_path_efficiency: number;   // Motion straightness (Straight Dist / Actual Dist)
  avg_hit_offset_deg: number;    // Absolute precision offset (deg)
  avg_decel_ratio: number;       // Micro-correction / Deceleration phase time ratio (%)
  fpe_score: number;             // First-Action Positioning Efficiency Index
  
  // Directional performance bias logs
  left_overshoots: number;
  right_overshoots: number;
  vertical_overshoots: number;

  // Fatigue Diagnostics
  fatigue_index_pct: number;      // (avg_time_last_10 - avg_time_first_10) / avg_time_first_10 * 100
  accuracy_decay_pct: number;     // accuracy_first_10 - accuracy_last_10
  efficiency_decay_pct: number;   // path_efficiency_first_10 - path_efficiency_last_10
}

// 30 calibration targets mapping different muscle memory zones within visible FOV bounds
const CALIBRATION_TARGETS = [
  // 1-5: Warmup / Wrist Micro-adjustments (5° to 15°)
  { yaw: 8, pitch: 2, label: '🎯 阶段 1：手腕微调 8°' },
  { yaw: -12, pitch: -4, label: '🎯 阶段 1：手腕微调 12°' },
  { yaw: 15, pitch: 5, label: '🎯 阶段 1：小范围拉枪 15°' },
  { yaw: -6, pitch: -3, label: '🎯 阶段 1：精度微调 6°' },
  { yaw: 10, pitch: 4, label: '🎯 阶段 1：小范围拉枪 10°' },

  // 6-10: Medium Range Wrist-Arm transition (20° to 35°)
  { yaw: -25, pitch: -6, label: '🎯 阶段 2：中范围拉枪 25°' },
  { yaw: 35, pitch: 5, label: '🎯 阶段 2：中大范围控枪 35°' },
  { yaw: -20, pitch: -5, label: '🎯 阶段 2：中范围定位 20°' },
  { yaw: 30, pitch: -4, label: '🎯 阶段 2：中大范围控枪 30°' },
  { yaw: -28, pitch: 6, label: '🎯 阶段 2：中范围定位 28°' },

  // 11-15: Wide Arm Translation Sweeps (40° to 48° - visible at the edges of the screen)
  { yaw: -45, pitch: 0, label: '💪 阶段 3：⬅️ 极限大拉枪 45° (可视边界)' },
  { yaw: 48, pitch: 0, label: '💪 阶段 3：➡️ 极限大拉枪 48° (可视边界)' },
  { yaw: -42, pitch: 4, label: '💪 阶段 3：⬅️ 极限大拉枪 42° (可视边界)' },
  { yaw: 45, pitch: -6, label: '💪 阶段 3：➡️ 极限大拉枪 45° (可视边界)' },
  { yaw: -48, pitch: -2, label: '💪 阶段 3：⬅️ 极限大拉枪 48° (可视边界)' },

  // 16-20: Mixed Fatigue Interludes (8° to 38°)
  { yaw: 12, pitch: -8, label: '🎯 阶段 4：疲劳抗性微调 12°' },
  { yaw: -30, pitch: 5, label: '🎯 阶段 4：中范围复位 30°' },
  { yaw: 8, pitch: 3, label: '🎯 阶段 4：高压微调 8°' },
  { yaw: -38, pitch: -5, label: '🎯 阶段 4：疲劳大拉枪 38°' },
  { yaw: 18, pitch: 4, label: '🎯 阶段 4：精度定位 18°' },

  // 21-25: Extreme Sweeps at the absolute limits of the visible screen (45° to 48°)
  { yaw: -48, pitch: 0, label: '⚡ 阶段 5：⬅️ 极限宽屏拉枪 48°' },
  { yaw: 48, pitch: 2, label: '⚡ 阶段 5：➡️ 极限宽屏拉枪 48°' },
  { yaw: -46, pitch: -4, label: '⚡ 阶段 5：⬅️ 极限宽屏拉枪 46°' },
  { yaw: 46, pitch: 0, label: '⚡ 阶段 5：➡️ 极限宽屏拉枪 46°' },
  { yaw: -45, pitch: 3, label: '⚡ 阶段 5：⬅️ 极限宽屏拉枪 45°' },

  // 26-30: Fatigued Final Calibration (5° to 35° consistency checks)
  { yaw: -15, pitch: -6, label: '🩸 阶段 6：疲劳收尾 15°' },
  { yaw: 5, pitch: 2, label: '🩸 阶段 6：终局微调 5°' },
  { yaw: -35, pitch: 6, label: '🩸 阶段 6：手腕-手臂摆动 35°' },
  { yaw: 10, pitch: -3, label: '🩸 阶段 6：终局小甩 10°' },
  { yaw: -25, pitch: 4, label: '🩸 阶段 6：极限耐力定位 25°' }
];

// Audio feedbacks (reused single shared context to bypass browser autoplay/limit blocks)
let sharedAudioCtx: AudioContext | null = null;

const playBeep = (type: 'hit' | 'spawn' | 'finish') => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioContextClass();
    }
    
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'hit') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(650, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    } else if (type === 'spawn') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, ctx.currentTime);
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
    } else if (type === 'finish') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    }
  } catch (e) {
    console.error("Audio playback error", e);
  }
};

export function TelemetryView() {
  // 3-Stage pipeline states
  const [pipelineStage, setPipelineStage] = useState<'setup' | 'stage1' | 'stage2' | 'stage3' | 'report'>('setup');
  
  // Historical data for comparison
  const [baselineData, setBaselineData] = useState<TelemetryData | null>(null);
  const [lowSensData, setLowSensData] = useState<TelemetryData | null>(null);
  const [highSensData, setHighSensData] = useState<TelemetryData | null>(null);

  // Calibration test runner state
  const [testActive, setTestActive] = useState(false);
  const [testPhase, setTestPhase] = useState<'idle' | 'flick' | 'tracking' | 'finished'>('idle');
  const [flickTargetIndex, setFlickTargetIndex] = useState(0); 
  const [trackingTimer, setTrackingTimer] = useState(15); 
  const [pointerLocked, setPointerLocked] = useState(false);

  // Refs for DOM nodes
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // User input settings during setup
  const [testDpi, setTestDpi] = useState<number>(800);
  const [testSens, setTestSens] = useState<number>(1.176); // CS2 pro baseline default
  const [testGameId, setTestGameId] = useState('cs2');
  
  // Custom Game resolution configuration
  const [canvasWidth, setCanvasWidth] = useState<number>(1280);
  const [canvasHeight, setCanvasHeight] = useState<number>(960);
  const [useStretch, setUseStretch] = useState(true);

  // Calculated boundaries based on baseline
  const [lowSensTest, setLowSensTest] = useState<number>(1.0);
  const [highSensTest, setHighSensTest] = useState<number>(1.35);

  // Temp telemetry container for active run
  const webTelemetry = useRef({
    flick_count: 0,
    click_count: 0,
    hit_count: 0,
    overshoot_count: 0,
    undershoot_count: 0,
    jitter_sum: 0.0,
    
    flick_times: [] as number[],
    reaction_times: [] as number[],
    peak_velocities: [] as number[],
    path_efficiencies: [] as number[],
    hit_offsets: [] as number[],
    decel_ratios: [] as number[],
    hit_outcomes: [] as boolean[],
    
    left_overshoots: 0,
    right_overshoots: 0,
    vertical_overshoots: 0,
  });

  const cameraYaw = useRef(0.0);
  const cameraPitch = useRef(0.0);
  const targetYaw = useRef(0.0);
  const targetPitch = useRef(0.0);
  const targetRadiusDeg = useRef(1.8);
  
  const strokeHistory = useRef<Array<{ t: number; yaw: number; pitch: number }>>([]);
  const lastMouseMoveTime = useRef(Date.now());
  const trackingTimeStart = useRef(Date.now());
  const trackingCenterYaw = useRef(0.0);
  const trackingCenterPitch = useRef(0.0);

  // Kinematic state trackers per flick
  const targetSpawnTime = useRef(Date.now());
  const flickStartedTime = useRef(0);
  const peakVelocityTime = useRef(0);
  const peakVelocityValue = useRef(0);


  // Determine current active sensitivity for the running test
  const getActiveSens = () => {
    if (pipelineStage === 'stage1') return testSens;
    if (pipelineStage === 'stage2') return lowSensTest;
    if (pipelineStage === 'stage3') return highSensTest;
    return testSens;
  };

  // Lock pointer inside canvas
  const requestLock = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.requestPointerLock();
    }
  };

  // Trigger full screen and begin direct web calibration
  const launchWebTest = async () => {
    // Set active first so the container is visible and rendered in the DOM
    setTestActive(true);
    setTestPhase('flick');

    // Reset trackers immediately
    cameraYaw.current = 0.0;
    cameraPitch.current = 0.0;
    
    const tOffset = CALIBRATION_TARGETS[0];
    targetYaw.current = tOffset.yaw;
    targetPitch.current = tOffset.pitch;
    strokeHistory.current = [{
      t: Date.now(),
      yaw: 0.0,
      pitch: 0.0
    }];

    setFlickTargetIndex(0);
    setTrackingTimer(5);

    setTimeout(async () => {
      const container = containerRef.current;
      if (!container) return;

      try {
        if (container.requestFullscreen) {
          await container.requestFullscreen();
        } else if ((container as any).webkitRequestFullscreen) {
          await (container as any).webkitRequestFullscreen();
        }
        
        webTelemetry.current = {
          flick_count: 0,
          click_count: 0,
          hit_count: 0,
          overshoot_count: 0,
          undershoot_count: 0,
          jitter_sum: 0.0,
          flick_times: [],
          reaction_times: [],
          peak_velocities: [],
          path_efficiencies: [],
          hit_offsets: [],
          decel_ratios: [],
          hit_outcomes: [],
          left_overshoots: 0,
          right_overshoots: 0,
          vertical_overshoots: 0,
        };
        
        targetSpawnTime.current = Date.now();
        flickStartedTime.current = 0;
        peakVelocityTime.current = 0;
        peakVelocityValue.current = 0;
      } catch (err) {
        console.error("Fullscreen error", err);
        setTestActive(false);
        setTestPhase('idle');
        alert("无法进入全屏模式，请确保浏览器允许全屏请求。");
      }
    }, 50);
  };

  // Monitor pointer lock state changes
  useEffect(() => {
    const handlePointerLockChange = () => {
      const isLocked = document.pointerLockElement === canvasRef.current;
      setPointerLocked(isLocked);
    };

    const handleFullscreenChange = () => {
      const isFullscreen = !!(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement
      );
      if (!isFullscreen && testActive) {
        setTestActive(false);
        setTestPhase('idle');
      }
    };

    document.addEventListener('pointerlockchange', handlePointerLockChange);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [testActive]);

  const spawnNextFlickTarget = (index: number) => {
    if (index >= CALIBRATION_TARGETS.length) {
      setTestPhase('tracking');
      setTrackingTimer(5);
      trackingTimeStart.current = Date.now();
      trackingCenterYaw.current = cameraYaw.current;
      trackingCenterPitch.current = cameraPitch.current;
      targetYaw.current = cameraYaw.current;
      targetPitch.current = cameraPitch.current;
      strokeHistory.current = [];
      return;
    }

    const tOffset = CALIBRATION_TARGETS[index];
    targetYaw.current = cameraYaw.current + tOffset.yaw;
    targetPitch.current = cameraPitch.current + tOffset.pitch;
    
    strokeHistory.current = [{
      t: Date.now(),
      yaw: cameraYaw.current,
      pitch: cameraPitch.current
    }];
    
    playBeep('spawn');
    targetSpawnTime.current = Date.now();
    flickStartedTime.current = 0;
    peakVelocityTime.current = 0;
    peakVelocityValue.current = 0;
  };

  const analyzeAngulerStroke = (history: typeof strokeHistory.current, didHit: boolean) => {
    if (history.length < 5) return;

    const velocities: number[] = [];
    const times = history.map(h => h.t);
    const yaws = history.map(h => h.yaw);
    const pitches = history.map(h => h.pitch);

    const totalDyaw = yaws[yaws.length - 1] - yaws[0];
    const totalDpitch = pitches[pitches.length - 1] - pitches[0];
    const totalDist = Math.sqrt(totalDyaw * totalDyaw + totalDpitch * totalDpitch);

    if (totalDist < 0.5) return;

    for (let i = 1; i < history.length; i++) {
      const dt = (times[i] - times[i - 1]) / 1000.0;
      if (dt > 0) {
        const dyaw = yaws[i] - yaws[i - 1];
        const dpitch = pitches[i] - pitches[i - 1];
        velocities.push(Math.sqrt(dyaw * dyaw + dpitch * dpitch) / dt);
      }
    }

    if (velocities.length === 0) return;

    const maxVel = Math.max(...velocities);
    if (maxVel < 8.0) return; // not a flick stroke

    webTelemetry.current.flick_count += 1;
    if (didHit) {
      webTelemetry.current.hit_count += 1;
    }

    // Capture straightness path efficiency
    const lineDistance = totalDist;
    let pathDistance = 0;
    for (let i = 1; i < history.length; i++) {
      const dyaw = yaws[i] - yaws[i - 1];
      const dpitch = pitches[i] - pitches[i - 1];
      pathDistance += Math.sqrt(dyaw * dyaw + dpitch * dpitch);
    }
    const pathEfficiency = pathDistance > 0 ? Math.min(100, (lineDistance / pathDistance) * 100) : 100;
    webTelemetry.current.path_efficiencies.push(pathEfficiency);

    // Capture hit offset precision
    let diffYaw = targetYaw.current - cameraYaw.current;
    diffYaw = ((diffYaw + 180) % 360) - 180;
    if (diffYaw < -180) diffYaw += 360;
    const diffPitch = targetPitch.current - cameraPitch.current;
    const finalOffset = Math.sqrt(diffYaw * diffYaw + diffPitch * diffPitch);
    webTelemetry.current.hit_offsets.push(finalOffset);

    // Kinematic Phase Analysis: Accel & Decel ratios
    const tStart = flickStartedTime.current || targetSpawnTime.current + 100;
    const tPeak = peakVelocityTime.current || tStart + 100;
    const tClick = Date.now();
    
    const totalMoveTime = Math.max(10, tClick - tStart);
    const decelTime = Math.max(0, tClick - tPeak);
    const decelRatio = Math.min(100, Math.round((decelTime / totalMoveTime) * 100));
    webTelemetry.current.decel_ratios.push(decelRatio);

    // Save peak velocity
    webTelemetry.current.peak_velocities.push(maxVel);

    // Overshoot / Undershoot logic
    const half = Math.floor(yaws.length / 2);
    const vec1_yaw = yaws[half] - yaws[0];
    const vec1_pitch = pitches[half] - pitches[0];
    const vec2_yaw = yaws[yaws.length - 1] - yaws[half];
    const vec2_pitch = pitches[pitches.length - 1] - pitches[half];

    const mag1 = Math.sqrt(vec1_yaw * vec1_yaw + vec1_pitch * vec1_pitch);
    const mag2 = Math.sqrt(vec2_yaw * vec2_yaw + vec2_pitch * vec2_pitch);

    let overshoot = false;

    if (mag1 > 0 && mag2 > 0) {
      const dot = (vec1_yaw * vec2_yaw + vec1_pitch * vec2_pitch) / (mag1 * mag2);
      const angle = Math.acos(Math.max(-1, Math.min(1, dot))) * (180 / Math.PI);
      if (angle > 90) {
        overshoot = true;
        webTelemetry.current.overshoot_count += 1;

        // Categorize directional overshoot bias
        if (Math.abs(totalDyaw) > Math.abs(totalDpitch)) {
          if (totalDyaw > 0) webTelemetry.current.right_overshoots += 1;
          else webTelemetry.current.left_overshoots += 1;
        } else {
          webTelemetry.current.vertical_overshoots += 1;
        }
      }
    }

    if (!overshoot && velocities.length > 5) {
      const minMidVel = Math.min(...velocities.slice(1, -1));
      const lastVel = velocities[velocities.length - 1];
      if (minMidVel < maxVel * 0.15 && lastVel > minMidVel * 1.5) {
        webTelemetry.current.undershoot_count += 1;
      }
    }

    const meanVel = velocities.reduce((sum, v) => sum + v, 0) / velocities.length;
    const variance = velocities.reduce((sum, v) => sum + Math.pow(v - meanVel, 2), 0) / velocities.length;
    const jitter = Math.sqrt(variance) / 10.0;
    webTelemetry.current.jitter_sum += jitter;
  };

  useEffect(() => {
    let intervalId: any = null;
    if (testActive && testPhase === 'tracking') {
      intervalId = setInterval(() => {
        setTrackingTimer(t => {
          if (t <= 1) {
            clearInterval(intervalId);
            completeTest();
            return 0;
          }
          return t - 1;
        });
      }, 1000);
    }
    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [testActive, testPhase]);

  const completeTest = () => {
    if (document.exitPointerLock) document.exitPointerLock();
    if (document.exitFullscreen) {
      document.exitFullscreen();
    } else if ((document as any).webkitExitFullscreen) {
      (document as any).webkitExitFullscreen();
    }
    
    setPointerLocked(false);
    setTestPhase('finished');
    playBeep('finish');

    // Calculate aggregated metrics
    const totalFlickCount = webTelemetry.current.flick_count || CALIBRATION_TARGETS.length;
    const avgFlickTime = webTelemetry.current.flick_times.length > 0
      ? webTelemetry.current.flick_times.reduce((sum, t) => sum + t, 0) / webTelemetry.current.flick_times.length
      : 350;
    
    const avgReactTime = webTelemetry.current.reaction_times.length > 0
      ? webTelemetry.current.reaction_times.reduce((sum, t) => sum + t, 0) / webTelemetry.current.reaction_times.length
      : 210;

    const avgPeakVel = webTelemetry.current.peak_velocities.length > 0
      ? webTelemetry.current.peak_velocities.reduce((sum, v) => sum + v, 0) / webTelemetry.current.peak_velocities.length
      : 550;

    const avgPathEff = webTelemetry.current.path_efficiencies.length > 0
      ? webTelemetry.current.path_efficiencies.reduce((sum, e) => sum + e, 0) / webTelemetry.current.path_efficiencies.length
      : 85;

    const avgHitOffset = webTelemetry.current.hit_offsets.length > 0
      ? webTelemetry.current.hit_offsets.reduce((sum, o) => sum + o, 0) / webTelemetry.current.hit_offsets.length
      : 0.8;

    const avgDecelRatio = webTelemetry.current.decel_ratios.length > 0
      ? webTelemetry.current.decel_ratios.reduce((sum, r) => sum + r, 0) / webTelemetry.current.decel_ratios.length
      : 40;

    const acc = totalFlickCount > 0 ? (webTelemetry.current.hit_count / totalFlickCount) * 100 : 0;
    const fpeScore = avgFlickTime > 0 ? Math.round((acc * 1000) / avgFlickTime) : 0;

    // Segmented fatigue analysis: First 10 vs Last 10
    const flickTimesFirst10 = webTelemetry.current.flick_times.slice(0, 10);
    const hitOutcomesFirst10 = webTelemetry.current.hit_outcomes.slice(0, 10);
    const pathEffFirst10 = webTelemetry.current.path_efficiencies.slice(0, 10);

    const avgTimeFirst10 = flickTimesFirst10.length > 0
      ? flickTimesFirst10.reduce((s, v) => s + v, 0) / flickTimesFirst10.length
      : 300;
    const hitsFirst10 = hitOutcomesFirst10.filter(h => h).length;
    const accFirst10 = flickTimesFirst10.length > 0 ? (hitsFirst10 / flickTimesFirst10.length) * 100 : 0;
    const avgPathEffFirst10 = pathEffFirst10.length > 0
      ? pathEffFirst10.reduce((s, v) => s + v, 0) / pathEffFirst10.length
      : 85;

    const flickTimesLast10 = webTelemetry.current.flick_times.slice(-10);
    const hitOutcomesLast10 = webTelemetry.current.hit_outcomes.slice(-10);
    const pathEffLast10 = webTelemetry.current.path_efficiencies.slice(-10);

    const avgTimeLast10 = flickTimesLast10.length > 0
      ? flickTimesLast10.reduce((s, v) => s + v, 0) / flickTimesLast10.length
      : 300;
    const hitsLast10 = hitOutcomesLast10.filter(h => h).length;
    const accLast10 = flickTimesLast10.length > 0 ? (hitsLast10 / flickTimesLast10.length) * 100 : 0;
    const avgPathEffLast10 = pathEffLast10.length > 0
      ? pathEffLast10.reduce((s, v) => s + v, 0) / pathEffLast10.length
      : 85;

    const fatigueIndexPct = Math.round(((avgTimeLast10 - avgTimeFirst10) / Math.max(1, avgTimeFirst10)) * 100);
    const accuracyDecayPct = Math.round(accFirst10 - accLast10);
    const efficiencyDecayPct = Math.round(avgPathEffFirst10 - avgPathEffLast10);

    const result: TelemetryData = {
      game_id: testGameId,
      dpi: testDpi,
      sens: getActiveSens(),
      flick_count: totalFlickCount,
      click_count: webTelemetry.current.click_count || CALIBRATION_TARGETS.length,
      hit_count: webTelemetry.current.hit_count,
      overshoot_count: webTelemetry.current.overshoot_count,
      undershoot_count: webTelemetry.current.undershoot_count,
      jitter_sum: Math.round(webTelemetry.current.jitter_sum * 10) / 10,
      
      avg_flick_time_ms: Math.round(avgFlickTime),
      avg_reaction_time_ms: Math.round(avgReactTime),
      avg_peak_velocity: Math.round(avgPeakVel),
      avg_path_efficiency: Math.round(avgPathEff * 10) / 10,
      avg_hit_offset_deg: Math.round(avgHitOffset * 100) / 100,
      avg_decel_ratio: Math.round(avgDecelRatio),
      fpe_score: fpeScore,
      
      left_overshoots: webTelemetry.current.left_overshoots,
      right_overshoots: webTelemetry.current.right_overshoots,
      vertical_overshoots: webTelemetry.current.vertical_overshoots,

      fatigue_index_pct: fatigueIndexPct,
      accuracy_decay_pct: accuracyDecayPct,
      efficiency_decay_pct: efficiencyDecayPct,
    };

    setTestActive(false);

    // Save stage data and progress pipeline
    if (pipelineStage === 'stage1') {
      setBaselineData(result);
      const lowSens = Number((testSens * 0.85).toFixed(3));
      const highSens = Number((testSens * 1.15).toFixed(3));
      setLowSensTest(lowSens);
      setHighSensTest(highSens);
      setPipelineStage('stage2');
    } else if (pipelineStage === 'stage2') {
      setLowSensData(result);
      setPipelineStage('stage3');
    } else if (pipelineStage === 'stage3') {
      setHighSensData(result);
      setPipelineStage('report');
    }
  };

  // Full screen render frame loop
  useEffect(() => {
    if (!testActive || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animFrameId: number;

    const yawConstant = GAMES[testGameId]?.yaw || 0.022;
    const currentRunningSens = getActiveSens();

    const handleMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return;

      const now = Date.now();
      const deltaYaw = e.movementX * yawConstant * currentRunningSens;
      const deltaPitch = e.movementY * yawConstant * currentRunningSens;

      cameraYaw.current += deltaYaw;
      cameraPitch.current = Math.max(-85, Math.min(85, cameraPitch.current + deltaPitch));

      strokeHistory.current.push({ t: now, yaw: cameraYaw.current, pitch: cameraPitch.current });
      lastMouseMoveTime.current = now;

      // Track movement velocity for reaction times and peak velocity times
      const instVelocity = Math.sqrt(deltaYaw * deltaYaw + deltaPitch * deltaPitch) * 1000 / 16.6; // deg/s
      if (testPhase === 'flick') {
        if (instVelocity > 15 && flickStartedTime.current === 0) {
          flickStartedTime.current = now;
        }
        if (flickStartedTime.current !== 0 && instVelocity > peakVelocityValue.current) {
          peakVelocityValue.current = instVelocity;
          peakVelocityTime.current = now;
        }
      }
    };

    const handleMouseClick = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return;
      if (e.button !== 0) return;

      webTelemetry.current.click_count += 1;

      if (testPhase === 'flick') {
        const clickTimeMs = Date.now() - targetSpawnTime.current;
        webTelemetry.current.flick_times.push(clickTimeMs);

        // Record reaction time if it was never triggered by motion
        if (flickStartedTime.current === 0) {
          flickStartedTime.current = targetSpawnTime.current + Math.round(clickTimeMs * 0.4);
        }
        const actualReact = flickStartedTime.current - targetSpawnTime.current;
        webTelemetry.current.reaction_times.push(Math.max(50, actualReact));

        let diffYaw = targetYaw.current - cameraYaw.current;
        diffYaw = ((diffYaw + 180) % 360) - 180;
        if (diffYaw < -180) diffYaw += 360;

        const diffPitch = targetPitch.current - cameraPitch.current;
        const angularDist = Math.sqrt(diffYaw * diffYaw + diffPitch * diffPitch);

        const didHit = angularDist <= targetRadiusDeg.current;
        webTelemetry.current.hit_outcomes.push(didHit);

        analyzeAngulerStroke(strokeHistory.current, didHit);

        if (didHit) {
          playBeep('hit');
        }

        setFlickTargetIndex(idx => {
          const nextIdx = idx + 1;
          spawnNextFlickTarget(nextIdx);
          return nextIdx;
        });
      }
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mousedown', handleMouseClick);

    const testFovDeg = testGameId === 'valorant' ? 103 : 106.26;
    const fovRad = (testFovDeg * Math.PI) / 180;
    const focalLength = canvasWidth / (2 * Math.tan(fovRad / 2));

    const renderFrame = () => {
      ctx.fillStyle = '#080b10';
      ctx.fillRect(0, 0, canvasWidth, canvasHeight);

      // Draw virtual cylindrical grids
      ctx.strokeStyle = 'rgba(0, 242, 254, 0.04)';
      ctx.lineWidth = 1;
      
      for (let i = -180; i <= 180; i += 10) {
        let diff = i - cameraYaw.current;
        diff = ((diff + 180) % 360) - 180;
        if (diff < -180) diff += 360;
        
        if (Math.abs(diff) < testFovDeg / 2) {
          const screenX = canvasWidth / 2 + focalLength * Math.tan((diff * Math.PI) / 180);
          ctx.beginPath();
          ctx.moveTo(screenX, 0);
          ctx.lineTo(screenX, canvasHeight);
          ctx.stroke();
        }
      }

      for (let j = -80; j <= 80; j += 10) {
        const diffPitch = j - cameraPitch.current;
        if (Math.abs(diffPitch) < (testFovDeg * (canvasHeight / canvasWidth)) / 2) {
          const screenY = canvasHeight / 2 + focalLength * Math.tan((diffPitch * Math.PI) / 180);
          ctx.beginPath();
          ctx.moveTo(0, screenY);
          ctx.lineTo(canvasWidth, screenY);
          ctx.stroke();
        }
      }

      if (testPhase === 'flick') {
        let diffYaw = targetYaw.current - cameraYaw.current;
        diffYaw = ((diffYaw + 180) % 360) - 180;
        if (diffYaw < -180) diffYaw += 360;

        const diffPitch = targetPitch.current - cameraPitch.current;

        const isVisible = Math.abs(diffYaw) < testFovDeg / 2 && Math.abs(diffPitch) < (testFovDeg * (canvasHeight / canvasWidth)) / 2;

        if (isVisible) {
          const screenX = canvasWidth / 2 + focalLength * Math.tan((diffYaw * Math.PI) / 180);
          const screenY = canvasHeight / 2 + focalLength * Math.tan((diffPitch * Math.PI) / 180);
          const screenRadius = focalLength * Math.tan((targetRadiusDeg.current * Math.PI) / 180);

          ctx.shadowBlur = 18;
          ctx.shadowColor = 'var(--color-red)';
          ctx.fillStyle = 'rgba(255, 56, 56, 0.2)';
          ctx.strokeStyle = 'var(--color-red)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(screenX, screenY, Math.max(12, screenRadius), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.shadowBlur = 0;
          ctx.fillStyle = 'var(--color-red)';
          ctx.beginPath();
          ctx.arc(screenX, screenY, 4, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Dynamic high-visibility off-screen arrow with distance degrees display
          const angleToTarget = Math.atan2(diffPitch, diffYaw);
          const arrowDist = 60;
          const arrowX = canvasWidth / 2 + Math.cos(angleToTarget) * (canvasWidth / 2 - arrowDist);
          const arrowY = canvasHeight / 2 + Math.sin(angleToTarget) * (canvasHeight / 2 - arrowDist);

          ctx.shadowBlur = 20;
          ctx.shadowColor = 'var(--color-red)';
          ctx.fillStyle = 'var(--color-red)';
          ctx.beginPath();
          ctx.moveTo(arrowX, arrowY);
          ctx.lineTo(arrowX - 18 * Math.cos(angleToTarget - 0.45), arrowY - 18 * Math.sin(angleToTarget - 0.45));
          ctx.lineTo(arrowX - 18 * Math.cos(angleToTarget + 0.45), arrowY - 18 * Math.sin(angleToTarget + 0.45));
          ctx.closePath();
          ctx.fill();

          // Render degree indicator
          ctx.save();
          ctx.shadowBlur = 0;
          ctx.fillStyle = 'rgba(255, 56, 56, 0.95)';
          ctx.font = 'bold 14px Inter, system-ui';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const textX = arrowX - 35 * Math.cos(angleToTarget);
          const textY = arrowY - 35 * Math.sin(angleToTarget);
          ctx.fillText(`${Math.round(Math.abs(diffYaw))}°`, textX, textY);
          ctx.restore();
        }

        // Draw active target movement action label
        const curTarget = CALIBRATION_TARGETS[flickTargetIndex];
        if (curTarget && curTarget.label) {
          ctx.save();
          ctx.font = 'bold 22px Inter, system-ui';
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.textAlign = 'center';
          ctx.shadowBlur = 8;
          ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
          ctx.fillText(curTarget.label, canvasWidth / 2, canvasHeight - 90);
          ctx.restore();
        }
      } else if (testPhase === 'tracking') {
        const now = (Date.now() - trackingTimeStart.current) / 1000.0;
        targetYaw.current = trackingCenterYaw.current + Math.sin(now * 1.6) * 22;
        targetPitch.current = trackingCenterPitch.current + Math.cos(now * 2.2) * 12;

        let diffYaw = targetYaw.current - cameraYaw.current;
        diffYaw = ((diffYaw + 180) % 360) - 180;
        if (diffYaw < -180) diffYaw += 360;

        const diffPitch = targetPitch.current - cameraPitch.current;

        const isVisible = Math.abs(diffYaw) < testFovDeg / 2 && Math.abs(diffPitch) < (testFovDeg * (canvasHeight / canvasWidth)) / 2;

        if (isVisible) {
          const screenX = canvasWidth / 2 + focalLength * Math.tan((diffYaw * Math.PI) / 180);
          const screenY = canvasHeight / 2 + focalLength * Math.tan((diffPitch * Math.PI) / 180);
          const screenRadius = focalLength * Math.tan((2.2 * Math.PI) / 180);

          ctx.shadowBlur = 18;
          ctx.shadowColor = 'var(--color-orange)';
          ctx.fillStyle = 'rgba(255, 159, 28, 0.15)';
          ctx.strokeStyle = 'var(--color-orange)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(screenX, screenY, Math.max(15, screenRadius), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.shadowBlur = 0;
          ctx.fillStyle = 'var(--color-orange)';
          ctx.beginPath();
          ctx.arc(screenX, screenY, 4, 0, Math.PI * 2);
          ctx.fill();

          const angularDist = Math.sqrt(diffYaw * diffYaw + diffPitch * diffPitch);
          if (angularDist <= 2.2) {
            webTelemetry.current.jitter_sum += (angularDist / 10.0) * 0.04;
          }
        } else {
          // If player slips behind target, draw guide arrow back in orange color
          const angleToTarget = Math.atan2(diffPitch, diffYaw);
          const arrowDist = 60;
          const arrowX = canvasWidth / 2 + Math.cos(angleToTarget) * (canvasWidth / 2 - arrowDist);
          const arrowY = canvasHeight / 2 + Math.sin(angleToTarget) * (canvasHeight / 2 - arrowDist);

          ctx.shadowBlur = 20;
          ctx.shadowColor = 'var(--color-orange)';
          ctx.fillStyle = 'var(--color-orange)';
          ctx.beginPath();
          ctx.moveTo(arrowX, arrowY);
          ctx.lineTo(arrowX - 18 * Math.cos(angleToTarget - 0.45), arrowY - 18 * Math.sin(angleToTarget - 0.45));
          ctx.lineTo(arrowX - 18 * Math.cos(angleToTarget + 0.45), arrowY - 18 * Math.sin(angleToTarget + 0.45));
          ctx.closePath();
          ctx.fill();

          // Render degree indicator
          ctx.save();
          ctx.shadowBlur = 0;
          ctx.fillStyle = 'rgba(255, 159, 28, 0.95)';
          ctx.font = 'bold 14px Inter, system-ui';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const textX = arrowX - 35 * Math.cos(angleToTarget);
          const textY = arrowY - 35 * Math.sin(angleToTarget);
          ctx.fillText(`${Math.round(Math.abs(diffYaw))}°`, textX, textY);
          ctx.restore();
        }
      }

      // Draw fixed crosshair
      ctx.shadowBlur = 10;
      ctx.shadowColor = 'var(--color-cyan)';
      ctx.strokeStyle = 'var(--color-cyan)';
      ctx.lineWidth = 2.5;
      const cx = canvasWidth / 2;
      const cy = canvasHeight / 2;
      const clen = 9;

      ctx.beginPath();
      ctx.moveTo(cx - clen - 4, cy);
      ctx.lineTo(cx - 4, cy);
      ctx.moveTo(cx + 4, cy);
      ctx.lineTo(cx + clen + 4, cy);
      ctx.moveTo(cx, cy - clen - 4);
      ctx.lineTo(cx, cy - 4);
      ctx.moveTo(cx, cy + 4);
      ctx.lineTo(cx, cy + clen + 4);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.fillStyle = 'var(--color-cyan)';
      ctx.beginPath();
      ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
      ctx.fill();

      const tNow = Date.now();
      if (strokeHistory.current.length > 0 && tNow - lastMouseMoveTime.current > 150) {
        analyzeAngulerStroke(strokeHistory.current, false);
        strokeHistory.current = [];
      }

      animFrameId = requestAnimationFrame(renderFrame);
    };

    renderFrame();

    return () => {
      cancelAnimationFrame(animFrameId);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mousedown', handleMouseClick);
    };
  }, [testActive, testPhase, canvasWidth, canvasHeight, pipelineStage]);

  // SVG flick coordinate generation
  const getFlickPathCoords = (stageData: TelemetryData | null) => {
    if (!stageData) return "M 10,120 Q 150,10 380,100";
    if (stageData.overshoot_count > stageData.undershoot_count * 1.5) {
      return "M 10,120 Q 80,-40 240,70 T 380,100"; // overshoot
    } else if (stageData.undershoot_count > stageData.overshoot_count * 1.5) {
      return "M 10,120 Q 120,40 180,110 T 380,100"; // undershoot
    }
    return "M 10,120 Q 150,10 380,100"; // clean
  };

  const canvasStyle: React.CSSProperties = testActive && useStretch ? {
    width: '100vw',
    height: '100vh',
    objectFit: 'fill',
    display: 'block'
  } : {
    width: `${canvasWidth}px`,
    height: `${canvasHeight}px`,
    display: 'block'
  };

  // Reset entire calibration
  const resetCalibration = () => {
    setBaselineData(null);
    setLowSensData(null);
    setHighSensData(null);
    setPipelineStage('setup');
  };

  // Professional evaluation logic based on 3-stage tests (incorporates FPE & Straightness & Decel ratio)
  const evaluateThreeStages = () => {
    if (!baselineData || !lowSensData || !highSensData) {
      return {
        recAction: 'maintain',
        suggestedSens: testSens,
        reason: '诊断数据不足，无法评估。',
        recRange: `${testSens} - ${testSens}`,
      };
    }

    const baseFpe = baselineData.fpe_score;
    const lowFpe = lowSensData.fpe_score;
    const highFpe = highSensData.fpe_score;

    const baseAcc = (baselineData.hit_count / baselineData.flick_count) * 100;
    const lowAcc = (lowSensData.hit_count / lowSensData.flick_count) * 100;
    const highAcc = (highSensData.hit_count / highSensData.flick_count) * 100;

    let recAction: 'maintain' | 'lower' | 'raise' = 'maintain';
    let suggestedSens = testSens;
    let recRange = '';
    let reason = '';

    // Step-Accuracy efficiency comparison (FPE decides the true sweet spot)
    const bestFpe = Math.max(baseFpe, lowFpe, highFpe);

    // Directional bias analysis
    let directionalAdvice = "";
    const totalOvershoots = baselineData.left_overshoots + baselineData.right_overshoots;
    if (totalOvershoots >= 3) {
      const leftRatio = baselineData.left_overshoots / totalOvershoots;
      if (leftRatio > 0.65) {
        directionalAdvice = "<br/><br/>⚠️ **发力方向偏差诊断**：检测到您在【向左甩枪】时过头率明显偏高（占横向过头的占空比 " + Math.round(leftRatio * 100) + "%）。这表明当您右手大鱼际肌群向内收缩时控制力稍逊。**建议：** 检查您的物理坐姿，将小臂向右外展 2~3 厘米，增加手腕向左摆动时的物理阻尼摩擦力。";
      } else if (leftRatio < 0.35) {
        directionalAdvice = "<br/><br/>⚠️ **发力方向偏差诊断**：检测到您在【向右甩枪】时过头率显著偏高（占横向过头的占空比 " + Math.round((1 - leftRatio) * 100) + "%）。这表明您的右手腕向外展（伸肌群）发力偏快且止动稍差。**建议：** 稍稍向左旋转您的鼠标垫（约 5~10°），以在右摆轨迹的后端增加微小肌肉制动效果。";
      }
    }

    // Kinematic phase diagnosis (hesitation vs overshooting)
    let decelAdvice = "";
    if (baselineData.avg_decel_ratio > 48) {
      decelAdvice = `<br/><br/>⏳ **微调耗时分析**：您的拉枪减速纠偏占比偏高 (${baselineData.avg_decel_ratio}%)。这表明您虽然能锁死目标，但在定位末端（Flick 终点）花费了过多时间进行“微小的抖动修正”。这是灵敏度稍高导致急停制动不足的典型体现。`;
    } else if (baselineData.avg_path_efficiency < 80) {
      decelAdvice = `<br/><br/>📐 **轨迹直度诊断**：您的拉枪轨迹直度 (直线与实际弧度比) 偏低 (${baselineData.avg_path_efficiency}%)，说明您的滑行路线呈现弧线而非直线。建议稍加锻炼手指的拉回控制，或小幅降低高度。`;
    }

    // Fatigue warning diagnostics
    let fatigueAdvice = "";
    if (baselineData.fatigue_index_pct > 15 || baselineData.accuracy_decay_pct > 10 || baselineData.efficiency_decay_pct > 8) {
      fatigueAdvice = `<br/><br/>🧠 **肌肉疲劳与持续控枪稳定性诊断**：<br/>在 30 次的长程高压测试中，您的定位动作呈现了明显的疲劳衰退特征：`;
      if (baselineData.fatigue_index_pct > 15) {
        fatigueAdvice += `<br/>• 相比前 10 次拉枪，后 10 次拉枪的**均值耗时上涨了 ${baselineData.fatigue_index_pct}%**，说明手臂肌肉疲劳导致发力变缓。`;
      }
      if (baselineData.accuracy_decay_pct > 10) {
        fatigueAdvice += `<br/>• 后期**定位命中率下降了 ${baselineData.accuracy_decay_pct}%**，大范围手臂拉扯消耗了您的定位精细控制力。`;
      }
      if (baselineData.efficiency_decay_pct > 8) {
        fatigueAdvice += `<br/>• 后期轨迹直度**衰减了 ${baselineData.efficiency_decay_pct}%**，这说明疲劳导致肌肉产生代偿发力，路径扭曲。`;
      }
      fatigueAdvice += `<br/>**优化建议：** 建议选用更轻量化鼠标（如 $<60\\text{g}$）以降低长程拉枪的手臂惯性负荷，并在坐姿中将手肘支点稳固在桌面上，分担斜方肌的支撑压力。`;
    } else {
      fatigueAdvice = `<br/><br/>🧠 **肌肉疲劳评估**：您的动作持久稳定性极佳！在后 10 次测试中，耗时与精度衰减非常平缓（耗时上涨 ${baselineData.fatigue_index_pct}%，命中精度衰减 ${baselineData.accuracy_decay_pct}%），说明此灵敏度阻尼非常适合您的肌肉耐力。`;
    }

    if (bestFpe === baseFpe || Math.abs(baseFpe - bestFpe) < 15) {
      recAction = 'maintain';
      suggestedSens = testSens;
      recRange = `${(testSens * 0.96).toFixed(3)} - ${(testSens * 1.03).toFixed(3)}`;
      reason = `🏆 **黄金肌肉记忆诊断书**：您的【基准速度 ${testSens}】拥有最高的一次定位效率指数 (FPE: **${baseFpe}**)。<br/><br/>数据证明，虽然低速下您的瞄准更加平缓，但定位耗时被拉长了约 ${lowSensData.avg_flick_time_ms - baselineData.avg_flick_time_ms}ms（在实战中意味着丧失首发开火权）；而在高速下，虽然反应变快，但命中率出现了下滑。您的基准速度能兼顾 **${Math.round(baseAcc)}% 的命中率** 和 **${baselineData.avg_flick_time_ms}ms 的极速响应**。这是典型的高阶肌肉突发状态，**强烈建议维持原生手感，无需修改灵敏度！**` + decelAdvice + directionalAdvice + fatigueAdvice;
    } else if (bestFpe === lowFpe) {
      recAction = 'lower';
      suggestedSens = Number((testSens * 0.94).toFixed(3));
      recRange = `${lowSensTest.toFixed(3)} - ${testSens.toFixed(3)}`;
      reason = `👇 **下调优化建议**：低灵敏度测试展现了更高的一次定位吞吐量 (FPE: **${lowFpe}**)。<br/><br/>在低速 ${lowSensTest} 下，您的定位平均耗时 (${lowSensData.avg_flick_time_ms}ms) 与基准相差无几，但命中率大幅提升了 ${Math.round(lowAcc - baseAcc)}%。这证明下调速度并没有阻碍您瞬间定位的能力，反而极大收拢了您多余的发力动作散布。建议小幅下调灵敏度至 **${suggestedSens}** 附近以寻求更高的稳定性。` + decelAdvice + directionalAdvice + fatigueAdvice;
    } else {
      recAction = 'raise';
      suggestedSens = Number((testSens * 1.06).toFixed(3));
      recRange = `${testSens.toFixed(3)} - ${highSensTest.toFixed(3)}`;
      reason = `👆 **上调优化建议**：高灵敏度测试在时间-准确度象限上得分最高 (FPE: **${highFpe}**)。<br/><br/>在高速 ${highSensTest} 下，由于物理阻力减少，您的拉枪平均耗时骤降至 **${highSensData.avg_flick_time_ms}ms**。同时，您的命中率依然保持在 ${Math.round(highAcc)}% 的极佳水平，说明您的微调定位控制极佳。建议将灵敏度提升至 **${suggestedSens}** 以增强瞬间拉人时的爆发效率。` + decelAdvice + directionalAdvice + fatigueAdvice;
    }

    return { recAction, suggestedSens, reason, recRange };
  };

  const finalEvaluation = pipelineStage === 'report' ? evaluateThreeStages() : null;

  return (
    <div style={{ width: '100%' }}>
      {/* Fullscreen wrapper always in the DOM but hidden via CSS when not active */}
      <div 
        ref={containerRef} 
        className="fullscreen-container"
        style={{ 
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          zIndex: 9999,
          display: testActive ? 'flex' : 'none',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          background: '#080b10',
          overflow: 'hidden'
        }}
      >
        {testActive && (
          <>
            {/* Top telemetry overlay bar during test */}
            <div 
              style={{ 
                width: '100%', 
                padding: '1.25rem 2rem', 
                background: 'rgba(17, 22, 34, 0.9)', 
                borderBottom: '1px solid var(--border-color)',
                display: 'flex', 
                justifyContent: 'space-between', 
                alignItems: 'center',
                position: 'absolute',
                top: 0,
                zIndex: 10000
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <span style={{ fontSize: '1.5rem' }}>🎯</span>
                <span style={{ fontFamily: 'var(--font-title)', fontWeight: 800, letterSpacing: '1px', color: 'var(--color-cyan)' }}>
                  SENSFLOW 物理轨迹捕捉中
                </span>
              </div>
              
              <div style={{ display: 'flex', gap: '2rem', alignItems: 'center' }}>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                  {testPhase === 'flick' && `【拉枪测试】完成度: ${flickTargetIndex} / ${CALIBRATION_TARGETS.length}`}
                  {testPhase === 'tracking' && `【跟枪测试】倒计时: ${trackingTimer}s`}
                </span>
                <span className="slider-val" style={{ color: 'var(--color-orange)', fontSize: '1rem' }}>
                  正在测试灵敏度: <strong style={{ color: '#fff', background: 'rgba(255,159,28,0.2)', padding: '0.1rem 0.5rem', borderRadius: '4px' }}>{getActiveSens()}</strong>
                </span>
                <button 
                  className="btn btn-secondary" 
                  style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }} 
                  onClick={completeTest}
                >
                  🚪 退出测试 (Esc)
                </button>
              </div>
            </div>

            <canvas 
              ref={canvasRef} 
              width={canvasWidth} 
              height={canvasHeight}
              onClick={requestLock}
              style={{
                ...canvasStyle,
                maxWidth: '100%',
                maxHeight: '100%',
                backgroundColor: '#080b10',
                cursor: pointerLocked ? 'none' : 'pointer',
                border: pointerLocked ? 'none' : '2px dashed var(--color-cyan)'
              }}
            />

            {!pointerLocked && (
              <div 
                onClick={requestLock}
                style={{ 
                  position: 'absolute', 
                  top: 0, left: 0, right: 0, bottom: 0,
                  background: 'rgba(8, 11, 16, 0.95)', 
                  display: 'flex', 
                  flexDirection: 'column', 
                  justifyContent: 'center', 
                  alignItems: 'center',
                  zIndex: 10001,
                  cursor: 'pointer'
                }}
              >
                <div style={{ fontSize: '4.5rem', marginBottom: '1.5rem', filter: 'drop-shadow(0 0 10px var(--color-cyan))' }}>🖱️</div>
                <h1 style={{ fontFamily: 'var(--font-title)', color: 'var(--color-cyan)', fontSize: '2.25rem', marginBottom: '0.75rem', fontWeight: 800 }}>
                  点击屏幕锁定鼠标
                </h1>
                <p style={{ color: 'var(--text-secondary)', fontSize: '1.05rem', maxWidth: '600px', textAlign: 'center', lineHeight: '1.6' }}>
                  当前测试灵敏度为: <strong style={{ color: 'var(--color-cyan)' }}>{getActiveSens()}</strong>
                </p>
                <span style={{ color: 'var(--color-orange)', fontSize: '0.9rem', marginTop: '1.5rem' }}>
                  请尽量<strong>快速且精准地</strong>甩枪击中出现的红色靶心。
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {!testActive && (
        /* Configuration and analytics report homepage grid */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          
          {/* Top pipeline stepper progress map */}
          <div className="card" style={{ padding: '1rem 1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontFamily: 'var(--font-title)', fontWeight: 700, fontSize: '1.05rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                📊 智能三阶段定位效率诊断进程 (3-Stage Calibrator)
              </h3>
              {pipelineStage !== 'setup' && (
                <button className="btn btn-secondary" style={{ padding: '0.25rem 0.75rem', fontSize: '0.8rem' }} onClick={resetCalibration}>
                  🔄 重置校准
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
              <div style={{ flex: 1, padding: '0.5rem', borderRadius: '6px', background: pipelineStage === 'stage1' ? 'rgba(0,242,254,0.1)' : 'rgba(255,255,255,0.02)', border: pipelineStage === 'stage1' ? '1px solid var(--color-cyan)' : '1px solid rgba(255,255,255,0.05)', textAlign: 'center', fontSize: '0.8rem' }}>
                <span style={{ display: 'block', fontWeight: 700, color: baselineData ? 'var(--color-green)' : 'inherit' }}>
                  Step 1: 基准效率测试 {baselineData ? '✔' : ''}
                </span>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Sens: {testSens}</span>
              </div>
              <div style={{ flex: 1, padding: '0.5rem', borderRadius: '6px', background: pipelineStage === 'stage2' ? 'rgba(0,242,254,0.1)' : 'rgba(255,255,255,0.02)', border: pipelineStage === 'stage2' ? '1px solid var(--color-cyan)' : '1px solid rgba(255,255,255,0.05)', textAlign: 'center', fontSize: '0.8rem' }}>
                <span style={{ display: 'block', fontWeight: 700, color: lowSensData ? 'var(--color-green)' : 'inherit' }}>
                  Step 2: 低速阈值定位 {lowSensData ? '✔' : ''}
                </span>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Sens: {lowSensTest || '--'}</span>
              </div>
              <div style={{ flex: 1, padding: '0.5rem', borderRadius: '6px', background: pipelineStage === 'stage3' ? 'rgba(0,242,254,0.1)' : 'rgba(255,255,255,0.02)', border: pipelineStage === 'stage3' ? '1px solid var(--color-cyan)' : '1px solid rgba(255,255,255,0.05)', textAlign: 'center', fontSize: '0.8rem' }}>
                <span style={{ display: 'block', fontWeight: 700, color: highSensData ? 'var(--color-green)' : 'inherit' }}>
                  Step 3: 高速阈值反应 {highSensData ? '✔' : ''}
                </span>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Sens: {highSensTest || '--'}</span>
              </div>
              <div style={{ flex: 1, padding: '0.5rem', borderRadius: '6px', background: pipelineStage === 'report' ? 'rgba(57,255,20,0.1)' : 'rgba(255,255,255,0.02)', border: pipelineStage === 'report' ? '1px solid var(--color-green)' : '1px solid rgba(255,255,255,0.05)', textAlign: 'center', fontSize: '0.8rem' }}>
                <span style={{ display: 'block', fontWeight: 700 }}>Step 4: 多维效率报告</span>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>速度-准度黄金平衡点</span>
              </div>
            </div>
          </div>

          <div className="grid-2col" style={{ marginTop: '1rem' }}>
            {pipelineStage !== 'report' ? (
              <>
                {/* Left Column: Config or Active Stage Test Card */}
                {pipelineStage === 'setup' ? (
                  /* Initial setup form */
                  <div className="card">
                    <h2 className="card-title">1. 配置测试基准与分辨率</h2>
                    
                    <div className="grid-3col">
                      <div className="form-group">
                        <label className="form-label">测试 DPI</label>
                        <input 
                          type="number" 
                          className="form-input" 
                          value={testDpi} 
                          onChange={(e) => setTestDpi(parseInt(e.target.value) || 800)}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">当前游戏 Sens</label>
                        <input 
                          type="number" 
                          className="form-input" 
                          value={testSens} 
                          step={0.01}
                          onChange={(e) => setTestSens(parseFloat(e.target.value) || 1.0)}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">对齐游戏</label>
                        <select className="form-select" value={testGameId} onChange={(e) => setTestGameId(e.target.value)}>
                          {Object.values(GAMES).map((g) => (
                            <option key={g.id} value={g.id}>{g.name.split('/')[0].trim()}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="cm360-display-wrapper" style={{ marginBottom: '1.5rem', background: 'rgba(0,0,0,0.2)' }}>
                      <h3 style={{ fontSize: '0.85rem', color: 'var(--text-primary)', marginBottom: '0.75rem', fontWeight: 600 }}>
                        ⚙️ 游戏分辨率设定 (对齐实际拉伸画幅)
                      </h3>
                      <div className="grid-2col">
                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>分辨率宽度</label>
                          <select 
                            className="form-select" 
                            value={canvasWidth} 
                            onChange={(e) => {
                              const w = parseInt(e.target.value);
                              setCanvasWidth(w);
                              if (w === 1280) setCanvasHeight(960);
                              if (w === 1920) setCanvasHeight(1080);
                              if (w === 2560) setCanvasHeight(1440);
                            }}
                          >
                            <option value={1920}>1920 (16:9 原生)</option>
                            <option value={1280}>1280 (4:3 拉伸比例)</option>
                            <option value={2560}>2560 (2K 16:9)</option>
                          </select>
                        </div>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>分辨率高度</label>
                          <input 
                            type="number" 
                            className="form-input" 
                            value={canvasHeight} 
                            onChange={(e) => setCanvasHeight(parseInt(e.target.value) || 960)}
                          />
                        </div>
                      </div>

                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', marginTop: '1rem' }}>
                        <input 
                          type="checkbox" 
                          checked={useStretch} 
                          onChange={(e) => setUseStretch(e.target.checked)} 
                          style={{ width: '15px', height: '15px', accentColor: 'var(--color-cyan)' }}
                        />
                        <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>开启拉伸渲染 (4:3 Stretched)</span>
                      </label>
                    </div>

                    <button className="btn" style={{ width: '100%', padding: '0.9rem' }} onClick={() => setPipelineStage('stage1')}>
                      下一步：开始诊断测试
                    </button>
                  </div>
                ) : (
                  /* Run current test stage card */
                  <div className="card" style={{ border: '1px solid var(--border-color-glow)' }}>
                    <h2 className="card-title" style={{ borderColor: 'var(--color-cyan)' }}>
                      {pipelineStage === 'stage1' && `步骤 1: 进行基准定位效率测试`}
                      {pipelineStage === 'stage2' && `步骤 2: 进行低速端定位效率测试`}
                      {pipelineStage === 'stage3' && `步骤 3: 进行高速端定位效率测试`}
                    </h2>
                    
                    <div className="cm360-display-wrapper" style={{ marginBottom: '1.5rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                        <span>测试灵敏度 (Sens)</span>
                        <strong style={{ color: 'var(--color-cyan)', fontSize: '1rem' }}>{getActiveSens()}</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        <span>物理转角距离 (cm/360)</span>
                        <strong style={{ color: 'var(--text-primary)' }}>
                          {Math.round(calculateCm360(testGameId, getActiveSens(), testDpi) * 100) / 100} cm
                        </strong>
                      </div>
                    </div>

                    <div style={{ background: 'rgba(255, 159, 28, 0.05)', border: '1px solid rgba(255, 159, 28, 0.15)', padding: '1rem', borderRadius: '6px', marginBottom: '1.5rem' }}>
                      <h4 style={{ margin: 0, color: 'var(--color-orange)', fontSize: '0.85rem', fontWeight: 700, marginBottom: '0.25rem' }}>
                        💡 重要测试指引 (追求极限爆发)
                      </h4>
                      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                        测试一次定位能力时，<strong>请保持在实战中的射击节奏（快速定位，瞬间击发）</strong>，而不要刻意为了高命中率而大幅放慢瞄准速度。本系统会自动提取您的“定位耗时”和“命中精度”二合一得分。
                      </p>
                    </div>

                    <button className="btn" style={{ width: '100%', padding: '1rem', fontSize: '1.05rem' }} onClick={launchWebTest}>
                      ⚡ 开始全屏直接测试 ({getActiveSens()})
                    </button>
                  </div>
                )}

                {/* Right Column: Mouse Sensitivity & Multi-game Real-time Conversion Panel */}
                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  <h2 className="card-title" style={{ borderColor: 'var(--color-cyan)' }}>
                    ⚙️ 鼠标物理距离与多游戏实时换算
                  </h2>
                  
                  {/* Metric 1: Physical cm/360 and cm/180 */}
                  <div className="cm360-display-wrapper" style={{ background: 'rgba(0,0,0,0.2)', padding: '1rem', borderRadius: '6px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>物理 360° 旋转单周距离</span>
                      <strong style={{ color: 'var(--color-cyan)', fontSize: '1.25rem' }}>
                        {(() => {
                          const val = calculateCm360(testGameId, getActiveSens(), testDpi);
                          return val ? `${val.toFixed(2)} cm` : '--';
                        })()}
                      </strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>物理 180° 转身半程扫掠</span>
                      <strong style={{ color: 'var(--text-primary)', fontSize: '1.05rem' }}>
                        {(() => {
                          const val = calculateCm360(testGameId, getActiveSens(), testDpi);
                          return val ? `${(val / 2).toFixed(2)} cm` : '--';
                        })()}
                      </strong>
                    </div>
                  </div>

                  {/* Visual mousepad segment */}
                  <div>
                    <span className="form-label" style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.5rem' }}>
                      🎛️ 电竞鼠标垫空间占用示意 (标准 45cm 宽度)
                    </span>
                    <div style={{
                      background: 'rgba(8, 11, 16, 0.4)',
                      border: '1px solid rgba(255, 255, 255, 0.05)',
                      borderRadius: '6px',
                      padding: '0.75rem 1rem',
                      position: 'relative'
                    }}>
                      {/* Scale marks */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.65rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                        <span>0cm</span>
                        <span>15cm</span>
                        <span>30cm</span>
                        <span>45cm</span>
                      </div>
                      
                      {/* Progress Bar Container */}
                      <div style={{
                        height: '12px',
                        background: 'rgba(255,255,255,0.05)',
                        borderRadius: '6px',
                        overflow: 'hidden',
                        position: 'relative'
                      }}>
                        {/* 180 range (orange) */}
                        <div style={{
                          position: 'absolute',
                          left: 0,
                          top: 0,
                          bottom: 0,
                          width: (() => {
                            const val = calculateCm360(testGameId, getActiveSens(), testDpi);
                            if (!val) return '0%';
                            const pct = Math.min(100, ((val / 2) / 45) * 100);
                            return `${pct}%`;
                          })(),
                          background: 'linear-gradient(90deg, rgba(255,159,28,0.2), var(--color-orange))',
                          transition: 'width 0.3s ease-out'
                        }} />
                        
                        {/* 360 marker (cyan line) */}
                        <div style={{
                          position: 'absolute',
                          left: (() => {
                            const val = calculateCm360(testGameId, getActiveSens(), testDpi);
                            if (!val) return '0%';
                            const pct = Math.min(100, (val / 45) * 100);
                            return `${pct}%`;
                          })(),
                          top: 0,
                          bottom: 0,
                          width: '3px',
                          background: 'var(--color-cyan)',
                          boxShadow: '0 0 8px var(--color-cyan)',
                          transition: 'left 0.3s ease-out'
                        }} />
                      </div>
                      
                      {/* Labels */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.5rem', fontSize: '0.7rem' }}>
                        <span style={{ color: 'var(--color-orange)' }}>
                          橙色: 180°转身 ({(calculateCm360(testGameId, getActiveSens(), testDpi) / 2).toFixed(1)}cm)
                        </span>
                        <span style={{ color: 'var(--color-cyan)' }}>
                          💡 360°旋转: {calculateCm360(testGameId, getActiveSens(), testDpi).toFixed(1)}cm
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Multi-game equivalence table */}
                  <div>
                    <span className="form-label" style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.5rem' }}>
                      🔄 保持相同物理手感 (cm/360) 的跨游戏 Sens 对照
                    </span>
                    <div style={{ overflowX: 'auto', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '6px' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', textAlign: 'left' }}>
                        <thead>
                          <tr style={{ background: 'rgba(255,255,255,0.02)', borderBottom: '1px solid rgba(255,255,255,0.05)', color: 'var(--text-secondary)' }}>
                            <th style={{ padding: '0.5rem 0.75rem' }}>对应游戏名称</th>
                            <th style={{ padding: '0.5rem 0.75rem', textAlign: 'right' }}>等效 Sens 换算值</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.values(GAMES).map((g) => {
                            const equiv = convertSensitivity(testGameId, getActiveSens(), testDpi, g.id, testDpi);
                            const isCurrent = g.id === testGameId;
                            return (
                              <tr key={g.id} style={{ 
                                borderBottom: '1px solid rgba(255,255,255,0.03)',
                                background: isCurrent ? 'rgba(0, 242, 254, 0.03)' : 'transparent'
                              }}>
                                <td style={{ padding: '0.5rem 0.75rem', fontWeight: isCurrent ? 700 : 400 }}>
                                  {g.name.split('/')[0].trim()} {isCurrent && <span style={{ color: 'var(--color-cyan)', fontSize: '0.65rem' }}>(当前)</span>}
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', fontWeight: 700, color: isCurrent ? 'var(--color-cyan)' : 'var(--text-primary)' }}>
                                  {g.id === 'pubg' ? equiv.sens : equiv.sens.toFixed(3)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              /* Report Stage: 2-Column Telemetry Dashboard */
              <>
                {/* Left Column: Comparison Table */}
                <div className="card">
                  <h2 className="card-title" style={{ borderColor: 'var(--color-green)' }}>三阶段多维运动特征对比大屏</h2>
                  
                  <div style={{ overflowX: 'auto', marginTop: '1rem' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', textAlign: 'center' }}>
                      <thead>
                        <tr style={{ borderBottom: '2px solid rgba(255,255,255,0.1)', color: 'var(--text-secondary)' }}>
                          <th style={{ padding: '0.75rem', textAlign: 'left' }}>物理动作维度</th>
                          <th style={{ padding: '0.75rem', color: 'var(--color-cyan)' }}>基准 ({testSens})</th>
                          <th style={{ padding: '0.75rem' }}>低速 ({lowSensTest})</th>
                          <th style={{ padding: '0.75rem' }}>高速 ({highSensTest})</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                          <td style={{ padding: '0.75rem', textAlign: 'left', fontWeight: 600 }}>定位命中率</td>
                          <td style={{ padding: '0.75rem', color: 'var(--color-cyan)', fontWeight: 700 }}>
                            {baselineData ? `${Math.round((baselineData.hit_count / baselineData.flick_count) * 100)}%` : '--'}
                          </td>
                          <td style={{ padding: '0.75rem' }}>
                            {lowSensData ? `${Math.round((lowSensData.hit_count / lowSensData.flick_count) * 100)}%` : '--'}
                          </td>
                          <td style={{ padding: '0.75rem' }}>
                            {highSensData ? `${Math.round((highSensData.hit_count / highSensData.flick_count) * 100)}%` : '--'}
                          </td>
                        </tr>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                          <td style={{ padding: '0.75rem', textAlign: 'left', fontWeight: 600 }}>平均拉枪耗时</td>
                          <td style={{ padding: '0.75rem', fontWeight: 700 }}>{baselineData ? `${baselineData.avg_flick_time_ms} ms` : '--'}</td>
                          <td style={{ padding: '0.75rem' }}>{lowSensData ? `${lowSensData.avg_flick_time_ms} ms` : '--'}</td>
                          <td style={{ padding: '0.75rem' }}>{highSensData ? `${highSensData.avg_flick_time_ms} ms` : '--'}</td>
                        </tr>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                          <td style={{ padding: '0.75rem', textAlign: 'left', fontWeight: 600 }}>开端反应延迟 (React)</td>
                          <td style={{ padding: '0.75rem' }}>{baselineData ? `${baselineData.avg_reaction_time_ms} ms` : '--'}</td>
                          <td style={{ padding: '0.75rem' }}>{lowSensData ? `${lowSensData.avg_reaction_time_ms} ms` : '--'}</td>
                          <td style={{ padding: '0.75rem' }}>{highSensData ? `${highSensData.avg_reaction_time_ms} ms` : '--'}</td>
                        </tr>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                          <td style={{ padding: '0.75rem', textAlign: 'left', fontWeight: 600 }}>拉枪轨迹直度 (Efficiency)</td>
                          <td style={{ padding: '0.75rem', color: 'var(--color-cyan)', fontWeight: 700 }}>{baselineData ? `${baselineData.avg_path_efficiency}%` : '--'}</td>
                          <td style={{ padding: '0.75rem' }}>{lowSensData ? `${lowSensData.avg_path_efficiency}%` : '--'}</td>
                          <td style={{ padding: '0.75rem' }}>{highSensData ? `${highSensData.avg_path_efficiency}%` : '--'}</td>
                        </tr>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                          <td style={{ padding: '0.75rem', textAlign: 'left', fontWeight: 600 }}>落点绝对偏差 (Precision)</td>
                          <td style={{ padding: '0.75rem' }}>{baselineData ? `${baselineData.avg_hit_offset_deg}°` : '--'}</td>
                          <td style={{ padding: '0.75rem' }}>{lowSensData ? `${lowSensData.avg_hit_offset_deg}°` : '--'}</td>
                          <td style={{ padding: '0.75rem' }}>{highSensData ? `${highSensData.avg_hit_offset_deg}°` : '--'}</td>
                        </tr>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                          <td style={{ padding: '0.75rem', textAlign: 'left', fontWeight: 600 }}>尾端减速纠偏时间占比</td>
                          <td style={{ padding: '0.75rem', color: 'var(--color-orange)' }}>{baselineData ? `${baselineData.avg_decel_ratio}%` : '--'}</td>
                          <td style={{ padding: '0.75rem' }}>{lowSensData ? `${lowSensData.avg_decel_ratio}%` : '--'}</td>
                          <td style={{ padding: '0.75rem' }}>{highSensData ? `${highSensData.avg_decel_ratio}%` : '--'}</td>
                        </tr>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'rgba(255, 56, 56, 0.01)' }}>
                          <td style={{ padding: '0.75rem', textAlign: 'left', fontWeight: 600 }}>
                            长程耗时衰退率 (疲劳度)
                            <span style={{ display: 'block', fontSize: '0.65rem', fontWeight: 400, color: 'var(--text-muted)' }}>后10次比前10次耗时增幅</span>
                          </td>
                          <td style={{ padding: '0.75rem', color: baselineData && baselineData.fatigue_index_pct > 15 ? 'var(--color-red)' : 'inherit', fontWeight: 700 }}>
                            {baselineData ? `${baselineData.fatigue_index_pct}%` : '--'}
                          </td>
                          <td style={{ padding: '0.75rem' }}>
                            {lowSensData ? `${lowSensData.fatigue_index_pct}%` : '--'}
                          </td>
                          <td style={{ padding: '0.75rem' }}>
                            {highSensData ? `${highSensData.fatigue_index_pct}%` : '--'}
                          </td>
                        </tr>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                          <td style={{ padding: '0.75rem', textAlign: 'left', fontWeight: 600 }}>
                            后期命中率衰退
                            <span style={{ display: 'block', fontSize: '0.65rem', fontWeight: 400, color: 'var(--text-muted)' }}>前10次减去后10次命中差</span>
                          </td>
                          <td style={{ padding: '0.75rem', color: baselineData && baselineData.accuracy_decay_pct > 10 ? 'var(--color-red)' : 'inherit', fontWeight: 700 }}>
                            {baselineData ? `${baselineData.accuracy_decay_pct}%` : '--'}
                          </td>
                          <td style={{ padding: '0.75rem' }}>
                            {lowSensData ? `${lowSensData.accuracy_decay_pct}%` : '--'}
                          </td>
                          <td style={{ padding: '0.75rem' }}>
                            {highSensData ? `${highSensData.accuracy_decay_pct}%` : '--'}
                          </td>
                        </tr>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'rgba(0, 242, 254, 0.02)' }}>
                          <td style={{ padding: '0.75rem', textAlign: 'left', fontWeight: 700, color: 'var(--color-cyan)' }}>
                            一次定位效率指数 (FPE)
                            <span style={{ display: 'block', fontSize: '0.65rem', fontWeight: 400, color: 'var(--text-muted)' }}>命中率 / 耗时综合比</span>
                          </td>
                          <td style={{ padding: '0.75rem', fontSize: '1.05rem', fontWeight: 800, color: 'var(--color-cyan)' }}>
                            {baselineData?.fpe_score ?? '--'}
                          </td>
                          <td style={{ padding: '0.75rem', fontSize: '1.05rem', fontWeight: 800 }}>
                            {lowSensData?.fpe_score ?? '--'}
                          </td>
                          <td style={{ padding: '0.75rem', fontSize: '1.05rem', fontWeight: 800 }}>
                            {highSensData?.fpe_score ?? '--'}
                          </td>
                        </tr>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                          <td style={{ padding: '0.75rem', textAlign: 'left', fontWeight: 600 }}>拉枪过头 / 不足次</td>
                          <td style={{ padding: '0.75rem', color: 'var(--color-red)' }}>
                            {baselineData ? `${baselineData.overshoot_count} / ${baselineData.undershoot_count}` : '--'}
                          </td>
                          <td style={{ padding: '0.75rem' }}>
                            {lowSensData ? `${lowSensData.overshoot_count} / ${lowSensData.undershoot_count}` : '--'}
                          </td>
                          <td style={{ padding: '0.75rem' }}>
                            {highSensData ? `${highSensData.overshoot_count} / ${highSensData.undershoot_count}` : '--'}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Render Baseline Trajectory SVG */}
                  <div style={{ marginTop: '1.25rem' }}>
                    <span className="form-label">基准定位动作物理轨迹图</span>
                    <div className="graph-container" style={{ height: '75px', display: 'block', padding: '0.5rem' }}>
                      <svg width="100%" height="100%" viewBox="0 0 400 200" style={{ overflow: 'visible' }}>
                        <line x1="0" y1="100" x2="400" y2="100" stroke="rgba(255,255,255,0.05)" strokeDasharray="5,5" />
                        <circle cx="380" cy="100" r="10" fill="none" stroke="var(--color-green)" strokeWidth="2" />
                        <circle cx="380" cy="100" r="3" fill="var(--color-green)" />
                        <path d={getFlickPathCoords(baselineData)} fill="none" stroke="var(--color-cyan)" strokeWidth="3" />
                      </svg>
                    </div>
                  </div>
                </div>

                {/* Right Column: Diagnostic Report Column */}
                <div className="card" style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <h2 className="card-title" style={{ borderColor: 'var(--color-green)' }}>🏆 职业级定位吞吐效率诊断书</h2>

                    {finalEvaluation && (
                      <div className={`rec-box ${finalEvaluation.recAction}`} style={{ margin: '1rem 0' }}>
                        <div className="rec-box-title" style={{ fontSize: '1.15rem' }}>
                          {finalEvaluation.recAction === 'maintain' && '🎯 建议维持基准速度 (Optimal Baseline)'}
                          {finalEvaluation.recAction === 'lower' && '👇 建议小幅下调灵敏度 (Optimal Down)'}
                          {finalEvaluation.recAction === 'raise' && '👆 建议小幅上调灵敏度 (Optimal Up)'}
                        </div>
                        
                        <p style={{ fontSize: '0.85rem', color: 'var(--text-primary)', marginTop: '0.5rem', lineHeight: '1.6' }} 
                           dangerouslySetInnerHTML={{ __html: finalEvaluation.reason }}>
                        </p>

                        <div style={{ marginTop: '1.25rem', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '1rem', textAlign: 'center' }}>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                            最终黄金物理灵敏度 (Target Sens)
                          </span>
                          <div className="rec-val-large" style={{ margin: '0.25rem 0', color: 'var(--color-cyan)', fontSize: '2.5rem' }}>
                            {finalEvaluation.suggestedSens}
                          </div>
                          
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            建议微调区间：<strong style={{ color: 'var(--text-primary)' }}>{finalEvaluation.recRange}</strong>
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div style={{ marginTop: '1.5rem', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '1rem' }}>
                    <button className="btn" style={{ width: '100%', marginBottom: '0.75rem' }} onClick={resetCalibration}>
                      🔄 重新开启完整三阶段校准
                    </button>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                      * FPE 指数与运动直度诊断由系统结合拉枪加速、惯性滑行、终点纠偏相拟合，符合职业筛选标准。
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
