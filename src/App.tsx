import { useState } from 'react';
import { Converter } from './components/Converter';
import { TelemetryView } from './components/TelemetryView';

function App() {
  const [activeTab, setActiveTab] = useState<'calibrator' | 'converter'>('calibrator');

  return (
    <div className="app-container">
      {/* Premium Header */}
      <header className="app-header">
        <div className="brand-section">
          <div className="brand-logo">
            <span>🎯</span> SENSFLOW
          </div>
          <div className="brand-tagline">FPS 职业级灵敏度量化分析与转换工具</div>
        </div>
        
        {/* Navigation Tabs - Flat Dual tab structure */}
        <nav className="tab-navigation">
          <button 
            className={`tab-btn ${activeTab === 'calibrator' ? 'active' : ''}`}
            onClick={() => setActiveTab('calibrator')}
          >
            🎯 轨迹采集与智能校准
          </button>
          <button 
            className={`tab-btn ${activeTab === 'converter' ? 'active' : ''}`}
            onClick={() => setActiveTab('converter')}
          >
            🔀 万能灵敏度换算
          </button>
        </nav>
      </header>

      {/* Main Content Area */}
      <main style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {activeTab === 'calibrator' && <TelemetryView />}
        {activeTab === 'converter' && <Converter />}
      </main>

      {/* Footer Info */}
      <footer style={{ marginTop: '3rem', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '1.5rem', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
        <p>SensFlow © 2026 | 基于物理转角与 3D 摄像机投影算法构建 | 适合 Github Pages 一键部署</p>
      </footer>
    </div>
  );
}

export default App;
