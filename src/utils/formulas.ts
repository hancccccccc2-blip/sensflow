export interface GameConfig {
  id: string;
  name: string;
  yaw: number; // yaw constant in degrees per count
  constant: number; // conversion constant
}

export const GAMES: Record<string, GameConfig> = {
  cs2: {
    id: 'cs2',
    name: 'CS2 / CS:GO / Source / Apex Legends',
    yaw: 0.022,
    constant: 41562.336, // 360 * 2.54 / (0.022)
  },
  valorant: {
    id: 'valorant',
    name: '无畏契约 (Valorant)',
    yaw: 0.07,
    constant: 13062.857, // 360 * 2.54 / (0.07)
  },
  overwatch2: {
    id: 'overwatch2',
    name: '守望先锋 2 / 使命召唤',
    yaw: 0.0066,
    constant: 138545.454, // 360 * 2.54 / (0.0066)
  },
  siege: {
    id: 'siege',
    name: '彩虹六号：围攻 (R6 Siege)',
    yaw: 0.0000444, // 0.00222 * 0.02 (default multiplier)
    constant: 2059459.46, // 360 * 2.54 / (0.0000444)
  },
  pubg: {
    id: 'pubg',
    name: '绝地求生 (PUBG)',
    yaw: 0.07,
    constant: 13062.857, // Same yaw base as Valorant, but non-linear slider
  },
};

// Convert in-game slider value to multiplier for PUBG
export function pubgSliderToSens(slider: number): number {
  // Formula: Multiplier = 0.002 * 1.012^Slider
  return 0.002 * Math.pow(1.012, slider);
}

// Convert actual sensitivity multiplier back to PUBG slider
export function pubgSensToSlider(sens: number): number {
  if (sens <= 0) return 0;
  const slider = Math.log(sens / 0.002) / Math.log(1.012);
  return Math.min(100, Math.max(0, Math.round(slider)));
}

/**
 * Calculates physical cm/360 distance based on game sensitivity and DPI
 */
export function calculateCm360(gameId: string, sens: number, dpi: number): number {
  if (sens <= 0 || dpi <= 0) return 0;

  if (gameId === 'pubg') {
    const actualSens = pubgSliderToSens(sens);
    return GAMES.pubg.constant / (actualSens * dpi);
  }

  const game = GAMES[gameId];
  if (!game) return 0;
  return game.constant / (sens * dpi);
}

/**
 * Calculates game sensitivity from physical cm/360 and DPI
 */
export function calculateSensFromCm360(gameId: string, cm360: number, dpi: number): number {
  if (cm360 <= 0 || dpi <= 0) return 0;

  if (gameId === 'pubg') {
    const actualSens = GAMES.pubg.constant / (cm360 * dpi);
    return pubgSensToSlider(actualSens);
  }

  const game = GAMES[gameId];
  if (!game) return 0;
  return game.constant / (cm360 * dpi);
}

/**
 * Converts sensitivity from one game to another
 */
export function convertSensitivity(
  srcGameId: string,
  srcSens: number,
  srcDpi: number,
  targetGameId: string,
  targetDpi: number
): { sens: number; cm360: number } {
  const cm360 = calculateCm360(srcGameId, srcSens, srcDpi);
  const targetSens = calculateSensFromCm360(targetGameId, cm360, targetDpi);
  return {
    sens: targetSens,
    cm360: cm360,
  };
}

/**
 * Calculates stretched aspect ratio visual multiplier and m_yaw adjustments
 */
export interface StretchResult {
  stretchRatio: number; // e.g. 1.333
  visualSpeedMultiplier: number; // how much faster horizontal feels
  recommendedYaw: number; // adjusted m_yaw for CS2, e.g. 0.0165
  horizontalCm360Stretched: number; // if yaw is corrected, horizontal physical distance increases
}

export function calculateStretchCompensation(
  nativeWidth: number,
  nativeHeight: number,
  gameWidth: number,
  gameHeight: number,
  baseCm360: number,
  gameId: string
): StretchResult {
  const nativeRatio = nativeWidth / nativeHeight;
  const gameRatio = gameWidth / gameHeight;

  // If playing stretched, gameRatio is smaller than nativeRatio (e.g. 4:3 is 1.33 vs 16:9 is 1.77)
  // stretchRatio = nativeRatio / gameRatio (e.g. 1.7777 / 1.3333 = 1.3333)
  const stretchRatio = gameRatio < nativeRatio ? nativeRatio / gameRatio : 1.0;

  // The horizontal cursor movement feels faster by the stretch factor
  const visualSpeedMultiplier = stretchRatio;

  // Base yaw (like CS2's 0.022)
  const baseYaw = gameId === 'cs2' ? 0.022 : 0.07;
  const recommendedYaw = baseYaw / stretchRatio; // e.g. 0.022 / 1.3333 = 0.0165

  // If player sets this yaw, horizontal sensitivity physically drops by 1 / stretchRatio.
  // So they have to move 1.33x more physical distance for horizontal 360
  const horizontalCm360Stretched = baseCm360 * stretchRatio;

  return {
    stretchRatio,
    visualSpeedMultiplier,
    recommendedYaw,
    horizontalCm360Stretched,
  };
}

/**
 * Calculates FOV in Radians based on aspect ratio
 */
export function getFovRadians(fovDeg: number, type: 'cs2_base' | 'horizontal_native', aspect: number): number {
  if (type === 'cs2_base') {
    // CS2 uses 4:3 base FOV. Calculate actual horizontal FOV for aspect
    const baseRad = (fovDeg * Math.PI) / 180;
    return 2 * Math.atan(Math.tan(baseRad / 2) * (aspect / (4 / 3)));
  }
  // Standard horizontal native FOV (Valorant/OW)
  return (fovDeg * Math.PI) / 180;
}

/**
 * Monitor Distance Matching (MDM) Formula
 * Calculates target sensitivity matching screen distance coefficient (0% = focal scaling, 75% = CS zoom, 100% = edge)
 */
export function calculateMonitorDistanceMatch(
  srcSens: number,
  srcFovDeg: number,
  srcFovType: 'cs2_base' | 'horizontal_native',
  srcAspect: number,
  targetFovDeg: number,
  targetFovType: 'cs2_base' | 'horizontal_native',
  targetAspect: number,
  coefficient: number // e.g. 0 for 0%, 0.75 for 75%, 1.33 for stretched limit
): number {
  const fov1 = getFovRadians(srcFovDeg, srcFovType, srcAspect);
  const fov2 = getFovRadians(targetFovDeg, targetFovType, targetAspect);

  if (coefficient === 0) {
    // 0% Match / Focal Scaling
    return srcSens * (Math.tan(fov2 / 2) / Math.tan(fov1 / 2));
  }

  // Monitor Distance coefficient match formula
  const num = Math.atan(coefficient * Math.tan(fov2 / 2));
  const den = Math.atan(coefficient * Math.tan(fov1 / 2));
  return srcSens * (num / den);
}

/**
 * Analyzes telemetry and generates recommendations
 */
export interface TelemetryReport {
  totalFlicks: number;
  overshootRate: number;
  undershootRate: number;
  jitterIndex: number;
  smoothnessScore: number;
  accuracy: number;
  recAction: 'lower' | 'raise' | 'maintain' | 'insufficient';
  recMultiplier: number;
  suggestedSens: number;
  reason: string;
}

export function generateTelemetryReport(
  overshootCount: number,
  undershootCount: number,
  jitterSum: number,
  flickCount: number,
  _clickCount: number,
  hitCount: number,
  currentSens: number,
  gameId: string
): TelemetryReport {
  if (flickCount < 5) {
    return {
      totalFlicks: flickCount,
      overshootRate: 0,
      undershootRate: 0,
      jitterIndex: 0,
      smoothnessScore: 100,
      accuracy: flickCount > 0 ? (hitCount / flickCount) * 100 : 100,
      recAction: 'insufficient',
      recMultiplier: 1.0,
      suggestedSens: currentSens,
      reason: '需要采集更多数据（至少进行 5 次拉枪）来进行量化评估。请继续在后台保持运行并进行游戏。',
    };
  }

  const overshootRate = overshootCount / flickCount;
  const undershootRate = undershootCount / flickCount;
  const accuracy = flickCount > 0 ? (hitCount / flickCount) * 100 : 0;

  // Jitter calculation (simplified index based on variance)
  const rawJitter = jitterSum / Math.max(1, flickCount);
  const jitterIndex = Math.min(10, rawJitter); // clamp
  const smoothnessScore = Math.max(0, Math.min(100, 100 - jitterIndex * 10));

  let recAction: 'lower' | 'raise' | 'maintain' = 'maintain';
  let recMultiplier = 1.0;
  let reason = '';

  const totalOversAndUnders = overshootCount + undershootCount;

  if (totalOversAndUnders < 3) {
    reason = '您的瞄准表现非常平稳，未检测到明显的拉枪偏差倾向。建议保持当前灵敏度。';
  } else {
    // We want a balanced overshoot/undershoot ratio (roughly 0.5)
    // If overshoots are significantly higher: sens is too high
    const overshootRatio = overshootCount / totalOversAndUnders;

    if (overshootRatio > 0.6) {
      recAction = 'lower';
      // Calculate how much to reduce. Max reduction 25%
      recMultiplier = 1.0 - (overshootRatio - 0.5) * 0.5;
      recMultiplier = Math.max(0.75, Math.min(0.95, recMultiplier));
      reason = `在检测到的拉枪修正中，【拉枪过头 (Overshoot)】占比高达 ${Math.round(overshootRatio * 100)}%。这强烈表明您的灵敏度偏高，导致手部无法及时制动。建议调低灵敏度。`;
    } else if (overshootRatio < 0.4) {
      recAction = 'raise';
      // Calculate how much to raise. Max raise 25%
      recMultiplier = 1.0 + (0.5 - overshootRatio) * 0.5;
      recMultiplier = Math.max(1.05, Math.min(1.25, recMultiplier));
      reason = `在检测到的拉枪修正中，【拉枪不足 (Undershoot)】占比高达 ${Math.round((1 - overshootRatio) * 100)}%。这意味着您经常需要做二次微调才能指到目标，拖慢了击杀速度。建议调高灵敏度。`;
    } else {
      reason = '您的拉枪过头与不足分布均匀（接近 50/50），属于正常的动作离散。这表明您的灵敏度与肌肉运动控制非常匹配。';
    }
  }

  // Adjust further if jitter is very high and we recommended maintaining or raising
  if (smoothnessScore < 60 && recAction !== 'lower') {
    recMultiplier = Math.max(0.85, recMultiplier * 0.9); // force decrease due to jitter
    recAction = 'lower';
    reason += ' 另外检测到跟枪抖动度较高（控枪平滑度偏低），这表示肌肉处于紧绷状态，推荐适度降低灵敏度以增加稳定性。';
  }

  let suggestedSens = currentSens * recMultiplier;
  if (gameId === 'pubg') {
    suggestedSens = Math.round(suggestedSens); // Pubg uses integer sliders
  } else {
    suggestedSens = Math.round(suggestedSens * 1000) / 1000;
  }

  return {
    totalFlicks: flickCount,
    overshootRate,
    undershootRate,
    jitterIndex,
    smoothnessScore,
    accuracy,
    recAction,
    recMultiplier,
    suggestedSens,
    reason,
  };
}
