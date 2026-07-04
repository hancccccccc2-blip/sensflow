import { useState, useEffect } from 'react';
import { GAMES, convertSensitivity, calculateCm360, calculateStretchCompensation, calculateMonitorDistanceMatch } from '../utils/formulas';

export function Converter() {
  // Source Sens State
  const [srcGame, setSrcGame] = useState('cs2');
  const [srcSens, setSrcSens] = useState<number>(1.5);
  const [srcDpi, setSrcDpi] = useState<number>(800);
  const [srcFov, setSrcFov] = useState<number>(90); // default for CS2 base
  const [srcFovType, setSrcFovType] = useState<'cs2_base' | 'horizontal_native'>('cs2_base');

  // Target Sens State
  const [targetGame, setTargetGame] = useState('valorant');
  const [targetDpi, setTargetDpi] = useState<number>(800);

  // Monitor Distance Matching State
  const [useMdm, setUseMdm] = useState(false);
  const [mdmCoefficient, setMdmCoefficient] = useState<number>(0); // 0% focal by default
  const [targetFov, setTargetFov] = useState<number>(103); // default Valorant FOV
  const [targetFovType, setTargetFovType] = useState<'cs2_base' | 'horizontal_native'>('horizontal_native');

  // Stretched Aspect Ratio State
  const [useStretch, setUseStretch] = useState(false);
  const [nativeWidth, setNativeWidth] = useState<number>(1920);
  const [nativeHeight, setNativeHeight] = useState<number>(1080);
  const [gameWidth, setGameWidth] = useState<number>(1280);
  const [gameHeight, setGameHeight] = useState<number>(960); // 4:3 stretched default

  // Results State
  const [cm360Src, setCm360Src] = useState<number>(0);
  const [cm360Target, setCm360Target] = useState<number>(0);
  const [convertedSens, setConvertedSens] = useState<number>(0);
  const [stretchData, setStretchData] = useState<any>(null);
  const [copied, setCopied] = useState(false);

  // Auto fov adjust when changing games
  useEffect(() => {
    if (srcGame === 'cs2' || srcGame === 'pubg') {
      setSrcFov(90);
      setSrcFovType('cs2_base');
    } else if (srcGame === 'valorant' || srcGame === 'overwatch2') {
      setSrcFov(103);
      setSrcFovType('horizontal_native');
    }
  }, [srcGame]);

  useEffect(() => {
    if (targetGame === 'cs2' || targetGame === 'pubg') {
      setTargetFov(90);
      setTargetFovType('cs2_base');
    } else if (targetGame === 'valorant' || targetGame === 'overwatch2') {
      setTargetFov(103);
      setTargetFovType('horizontal_native');
    }
  }, [targetGame]);

  // Perform calculations on state change
  useEffect(() => {
    // 1. Calculate source physical cm/360
    const rawCm360 = calculateCm360(srcGame, srcSens, srcDpi);
    setCm360Src(rawCm360);

    let finalSens = 0;

    // 2. Perform conversion
    if (useMdm) {
      // Monitor Distance Match conversion
      // Match scaling based on FOVs and aspect ratios
      const srcAspect = 16 / 9; // assume native 16:9 base for UI scaling
      const targetAspect = 16 / 9;
      
      const scaledSens = calculateMonitorDistanceMatch(
        srcSens,
        srcFov,
        srcFovType,
        srcAspect,
        targetFov,
        targetFovType,
        targetAspect,
        mdmCoefficient
      );
      
      // Scale by DPI ratio
      finalSens = (scaledSens * srcDpi) / targetDpi;
      
      // If target game has different yaw constants, adjust base
      if (srcGame !== targetGame) {
        // Convert to target game using standard ratio of yaw values
        const srcYaw = GAMES[srcGame]?.yaw || 0.022;
        const targetYaw = GAMES[targetGame]?.yaw || 0.022;
        if (srcGame === 'pubg') {
          // PUBG needs special multiplier math, fall back to cm/360 for stability
          const converted = convertSensitivity(srcGame, srcSens, srcDpi, targetGame, targetDpi);
          finalSens = converted.sens;
        } else if (targetGame === 'pubg') {
          const converted = convertSensitivity(srcGame, srcSens, srcDpi, targetGame, targetDpi);
          finalSens = converted.sens;
        } else {
          finalSens = finalSens * (srcYaw / targetYaw);
        }
      }
    } else {
      // Standard cm/360 physical match
      const converted = convertSensitivity(srcGame, srcSens, srcDpi, targetGame, targetDpi);
      finalSens = converted.sens;
    }

    if (targetGame === 'pubg') {
      setConvertedSens(Math.round(finalSens));
    } else {
      setConvertedSens(Math.round(finalSens * 10000) / 10000);
    }

    // 3. Stretched Resolution compensation
    if (useStretch) {
      const stretch = calculateStretchCompensation(
        nativeWidth,
        nativeHeight,
        gameWidth,
        gameHeight,
        rawCm360,
        targetGame
      );
      setStretchData(stretch);
    } else {
      setStretchData(null);
    }

    // Calculate target physical cm/360
    const targetCm = calculateCm360(targetGame, finalSens, targetDpi);
    setCm360Target(targetCm);
  }, [
    srcGame,
    srcSens,
    srcDpi,
    srcFov,
    srcFovType,
    targetGame,
    targetDpi,
    useMdm,
    mdmCoefficient,
    targetFov,
    targetFovType,
    useStretch,
    nativeWidth,
    nativeHeight,
    gameWidth,
    gameHeight,
  ]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="grid-2col" style={{ width: '100%' }}>
      {/* Configuration Column */}
      <div className="card">
        <h2 className="card-title">输入灵敏度配置 (Source)</h2>
        
        <div className="form-group">
          <label className="form-label">当前游戏</label>
          <select 
            className="form-select" 
            value={srcGame} 
            onChange={(e) => setSrcGame(e.target.value)}
          >
            {Object.values(GAMES).map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        </div>

        <div className="grid-2col">
          <div className="form-group">
            <label className="form-label">游戏内灵敏度</label>
            <input 
              type="number" 
              className="form-input" 
              value={srcSens} 
              step={srcGame === 'pubg' ? 1 : 0.05}
              min={0}
              onChange={(e) => setSrcSens(parseFloat(e.target.value) || 0)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">鼠标 DPI</label>
            <input 
              type="number" 
              className="form-input" 
              value={srcDpi} 
              step={50}
              min={100}
              onChange={(e) => setSrcDpi(parseInt(e.target.value) || 0)}
            />
          </div>
        </div>

        <div className="grid-2col">
          <div className="form-group">
            <label className="form-label">视场角 (FOV)</label>
            <input 
              type="number" 
              className="form-input" 
              value={srcFov} 
              onChange={(e) => setSrcFov(parseFloat(e.target.value) || 0)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">FOV 测量标准</label>
            <select 
              className="form-select" 
              value={srcFovType} 
              onChange={(e) => setSrcFovType(e.target.value as any)}
            >
              <option value="cs2_base">Source/CS2 (4:3 Base)</option>
              <option value="horizontal_native">Horizontal Native (Valorant/OW)</option>
            </select>
          </div>
        </div>

        {/* Advanced settings toggles */}
        <div style={{ marginTop: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* MDM Toggle */}
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
            <input 
              type="checkbox" 
              checked={useMdm} 
              onChange={(e) => setUseMdm(e.target.checked)} 
              style={{ width: '16px', height: '16px', accentColor: 'var(--color-cyan)' }}
            />
            <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>开启视距对齐 (Monitor Distance Match)</span>
          </label>

          {useMdm && (
            <div className="cm360-display-wrapper" style={{ animation: 'fadeIn 0.3s ease-in' }}>
              <div className="form-group">
                <label className="form-label">对齐系数 (Coefficient)</label>
                <select 
                  className="form-select" 
                  value={mdmCoefficient} 
                  onChange={(e) => setMdmCoefficient(parseFloat(e.target.value))}
                >
                  <option value={0}>0% (焦距对齐/极度推荐，保持中心微调一致)</option>
                  <option value={0.75}>75% (CS2 狙击开镜默认对齐)</option>
                  <option value={1.0}>100% (屏幕横向边缘对齐)</option>
                  <option value={1.33}>133% (4:3 边缘对齐)</option>
                </select>
              </div>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                * 视距对齐可在 FOV 不同的游戏间转换，或者在腰射与开镜手感间对齐，比单纯匹配 cm/360 更贴合人眼和微调直觉。
              </p>
            </div>
          )}

          {/* Stretched Resolution Toggle */}
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
            <input 
              type="checkbox" 
              checked={useStretch} 
              onChange={(e) => setUseStretch(e.target.checked)} 
              style={{ width: '16px', height: '16px', accentColor: 'var(--color-cyan)' }}
            />
            <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>开启 4:3 拉伸画面补偿 (Stretched Compensation)</span>
          </label>

          {useStretch && (
            <div className="cm360-display-wrapper" style={{ animation: 'fadeIn 0.3s ease-in' }}>
              <div className="grid-2col">
                <div className="form-group">
                  <label className="form-label">原生屏幕宽度 (如 1920)</label>
                  <input 
                    type="number" 
                    className="form-input" 
                    value={nativeWidth} 
                    onChange={(e) => setNativeWidth(parseInt(e.target.value) || 0)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">原生屏幕高度 (如 1080)</label>
                  <input 
                    type="number" 
                    className="form-input" 
                    value={nativeHeight} 
                    onChange={(e) => setNativeHeight(parseInt(e.target.value) || 0)}
                  />
                </div>
              </div>
              <div className="grid-2col">
                <div className="form-group">
                  <label className="form-label">游戏实际宽度 (如 1280)</label>
                  <input 
                    type="number" 
                    className="form-input" 
                    value={gameWidth} 
                    onChange={(e) => setGameWidth(parseInt(e.target.value) || 0)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">游戏实际高度 (如 960)</label>
                  <input 
                    type="number" 
                    className="form-input" 
                    value={gameHeight} 
                    onChange={(e) => setGameHeight(parseInt(e.target.value) || 0)}
                  />
                </div>
              </div>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                * 用于在 16:9 屏幕上使用拉伸分辨率（如 1280x960 stretched）的玩家，修正因拉伸导致的水平视觉感速度失调。
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Target Column & Results */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div className="card">
          <h2 className="card-title">转换目标配置 (Target)</h2>
          
          <div className="form-group">
            <label className="form-label">目标游戏</label>
            <select 
              className="form-select" 
              value={targetGame} 
              onChange={(e) => setTargetGame(e.target.value)}
            >
              {Object.values(GAMES).map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>

          <div className="grid-2col">
            <div className="form-group">
              <label className="form-label">鼠标 DPI</label>
              <input 
                type="number" 
                className="form-input" 
                value={targetDpi} 
                step={50}
                min={100}
                onChange={(e) => setTargetDpi(parseInt(e.target.value) || 0)}
              />
            </div>
            {useMdm && (
              <div className="form-group">
                <label className="form-label">目标视场角 (FOV)</label>
                <input 
                  type="number" 
                  className="form-input" 
                  value={targetFov} 
                  onChange={(e) => setTargetFov(parseFloat(e.target.value) || 0)}
                />
              </div>
            )}
          </div>
        </div>

        {/* Results Card */}
        <div className="card" style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <h2 className="card-title" style={{ borderColor: 'var(--color-violet)' }}>计算结果 (Results)</h2>
            
            <div style={{ textAlign: 'center', margin: '1.5rem 0' }}>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', textTransform: 'uppercase', display: 'block' }}>
                目标游戏建议灵敏度
              </span>
              <div className="rec-val-large" style={{ color: 'var(--color-cyan)' }}>
                {convertedSens}
              </div>
              <button 
                className="btn btn-secondary" 
                style={{ margin: '0 auto', fontSize: '0.8rem', padding: '0.4rem 1rem' }}
                onClick={() => copyToClipboard(convertedSens.toString())}
              >
                {copied ? '已复制 ✔' : '复制到剪贴板'}
              </button>
            </div>

            {/* cm/360 comparisons */}
            <div className="cm360-display-wrapper">
              <div className="cm360-label-group">
                <span>源物理 cm/360 距离</span>
                <span className="cm360-value">{Math.round(cm360Src * 100) / 100} cm</span>
              </div>
              <div className="cm360-bar-container">
                <div className="cm360-bar-fill" style={{ width: `${Math.min(100, (cm360Src / 100) * 100)}%` }}></div>
              </div>

              <div className="cm360-label-group" style={{ marginTop: '1rem' }}>
                <span>目标物理 cm/360 距离</span>
                <span className="cm360-value" style={{ color: 'var(--color-violet)' }}>
                  {Math.round(cm360Target * 100) / 100} cm
                </span>
              </div>
              <div className="cm360-bar-container">
                <div 
                  className="cm360-bar-fill" 
                  style={{ 
                    width: `${Math.min(100, (cm360Target / 100) * 100)}%`,
                    background: 'linear-gradient(90deg, var(--color-violet) 0%, var(--color-purple) 100%)' 
                  }}
                ></div>
              </div>
            </div>
          </div>

          {/* Stretched Compensation recommendation console commands */}
          {useStretch && stretchData && (
            <div style={{ marginTop: '1.5rem' }}>
              <h3 style={{ fontSize: '0.9rem', color: 'var(--text-primary)', marginBottom: '0.5rem', fontWeight: 600 }}>
                💡 4:3 拉伸分辨率优化建议 (仅针对 CS2 / Apex)
              </h3>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                您的游戏被横向拉伸了 <strong>{Math.round(stretchData.stretchRatio * 100) / 100}x</strong>。
                若要使拉伸后的水平画面像素滑动速度感与原生 16:9 保持 1:1 对齐（视觉一致性）：
              </p>
              <div className="console-box">
                <span>m_yaw {stretchData.recommendedYaw.toFixed(6)}</span>
                <button className="copy-btn" onClick={() => copyToClipboard(`m_yaw ${stretchData.recommendedYaw.toFixed(6)}`)}>
                  复制控制台命令
                </button>
              </div>
              <p style={{ fontSize: '0.75rem', color: 'var(--color-orange)', marginTop: '0.5rem' }}>
                ⚠️ 警告：设置后，您鼠标的横向物理 cm/360 将增加到 <strong>{Math.round(stretchData.horizontalCm360Stretched * 100) / 100} cm</strong>。肌肉记忆物理横纵比不再是 1:1，请谨慎选择！
              </p>
            </div>
          )}

          {/* DPI Latency optimization suggestion */}
          {srcDpi <= 800 && (
            <div style={{ marginTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '1rem' }}>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                🔥 <strong>职业级硬件延迟优化建议：</strong><br />
                检测到您目前使用 {srcDpi} DPI。建议在鼠标软件中修改为 <strong>1600 DPI</strong>。为了使您的转弯距离和手感完全保持一致，您的游戏内灵敏度需做如下修改：
              </p>
              <div className="console-box" style={{ background: 'rgba(0,242,254,0.05)', color: 'var(--color-cyan)', border: '1px solid rgba(0,242,254,0.2)' }}>
                <span>DPI: {srcDpi} ➜ 1600 | 建议灵敏度: {((srcSens * srcDpi) / 1600).toFixed(4)}</span>
                <button className="copy-btn" onClick={() => copyToClipboard(((srcSens * srcDpi) / 1600).toFixed(4))}>
                  复制灵敏度
                </button>
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                * 1600 DPI 能缩短传感器冷启动延迟约 1.5ms - 2ms，让拉枪第一瞬间更加顺滑。
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
