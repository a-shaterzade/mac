import React from 'react';
import { EngineeringSchematic } from '../shared/types';
import { fmtEng } from '../shared/unitBridge';

interface EngineeringSchematicProps {
  schematic: EngineeringSchematic;
}

export const EngineeringSchematicView: React.FC<EngineeringSchematicProps> = ({ schematic }) => {
  const { kind, caption, data } = schematic;

  const renderSvg = () => {
    if (kind === 'section') {
      const shape = String(data.shape || 'rectangle');
      const b = Number(data.b || 100);
      const h = Number(data.h || 150);
      const u = String(data.unit || 'mm');

      return (
        <svg viewBox="0 0 320 180" className="w-full max-w-[320px] h-auto" role="img" aria-label="Cross-section schematic">
          {/* Centroidal Axes */}
          <line x1="50" y1="90" x2="270" y2="90" stroke="#2C3B4E" strokeDasharray="4 3" strokeWidth="1" />
          <line x1="160" y1="16" x2="160" y2="164" stroke="#2C3B4E" strokeDasharray="4 3" strokeWidth="1" />

          {shape === 'rectangle' && (
            <rect x="108" y="34" width="104" height="112" fill="#22C55E" fillOpacity="0.16" stroke="#22C55E" strokeWidth="2" />
          )}
          {shape === 'hollow_box' && (
            <g>
              <rect x="104" y="32" width="112" height="116" fill="#22C55E" fillOpacity="0.18" stroke="#22C55E" strokeWidth="2" />
              <rect x="120" y="48" width="80" height="84" fill="#1B1C20" stroke="#22C55E" strokeWidth="1.5" />
            </g>
          )}
          {shape === 'circle' && (
            <circle cx="160" cy="90" r="54" fill="#22C55E" fillOpacity="0.16" stroke="#22C55E" strokeWidth="2" />
          )}
          {shape === 'hollow_circle' && (
            <g>
              <circle cx="160" cy="90" r="54" fill="#22C55E" fillOpacity="0.18" stroke="#22C55E" strokeWidth="2" />
              <circle cx="160" cy="90" r="32" fill="#1B1C20" stroke="#22C55E" strokeWidth="1.5" />
            </g>
          )}
          {shape === 'triangle' && (
            <polygon points="106,144 214,144 106,36" fill="#22C55E" fillOpacity="0.16" stroke="#22C55E" strokeWidth="2" />
          )}
          {shape === 'i_beam' && (
            <path
              d="M 106 32 L 214 32 L 214 48 L 169 48 L 169 132 L 214 132 L 214 148 L 106 148 L 106 132 L 151 132 L 151 48 L 106 48 Z"
              fill="#22C55E"
              fillOpacity="0.18"
              stroke="#22C55E"
              strokeWidth="2"
            />
          )}
          {shape === 't_section' && (
            <path
              d="M 102 34 L 218 34 L 218 52 L 170 52 L 170 146 L 150 146 L 150 52 L 102 52 Z"
              fill="#22C55E"
              fillOpacity="0.18"
              stroke="#22C55E"
              strokeWidth="2"
            />
          )}

          <text x="160" y="172" textAnchor="middle" fill="#92959D" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
            {shape.includes('circle') ? `D=${b} ${u}${shape === 'hollow_circle' ? `, Di=${h} ${u}` : ''}` : `b=${b} ${u}, h=${h} ${u}`}
          </text>
        </svg>
      );
    }

    if (kind === 'centroid') {
      const elements = (data.elements as Array<{ kind: string; sign: number; width: number; height: number; cx: number; cy: number }>) || [];
      const xBar = Number(data.xBar || 0);
      const yBar = Number(data.yBar || 0);

      let minX = xBar, maxX = xBar, minY = yBar, maxY = yBar;
      elements.forEach((e) => {
        const hw = e.kind === 'circle' || e.kind === 'semicircle' ? e.width : e.width / 2;
        const hh = e.kind === 'circle' || e.kind === 'semicircle' ? e.width : e.height / 2;
        minX = Math.min(minX, e.cx - hw);
        maxX = Math.max(maxX, e.cx + hw);
        minY = Math.min(minY, e.cy - hh);
        maxY = Math.max(maxY, e.cy + hh);
      });
      const pad = Math.max(maxX - minX, maxY - minY, 1) * 0.2;
      minX -= pad; maxX += pad; minY -= pad; maxY += pad;
      const sx = (x: number) => 30 + ((x - minX) / Math.max(1e-6, maxX - minX)) * 260;
      const sy = (y: number) => 155 - ((y - minY) / Math.max(1e-6, maxY - minY)) * 130;
      const scaleW = 260 / Math.max(1e-6, maxX - minX);
      const scaleH = 130 / Math.max(1e-6, maxY - minY);
      const sUniform = Math.min(scaleW, scaleH);

      return (
        <svg viewBox="0 0 320 180" className="w-full max-w-[340px] h-auto" role="img" aria-label="Composite centroid diagram">
          {elements.map((el, i) => {
            const fill = el.sign > 0 ? '#1685F8' : '#1B1C20';
            const fillOp = el.sign > 0 ? 0.22 : 1;
            const stroke = el.sign > 0 ? '#1685F8' : '#EF4444';
            const cxp = sx(el.cx);
            const cyp = sy(el.cy);
            if (el.kind === 'circle' || el.kind === 'semicircle') {
              const r = el.width * sUniform;
              return <circle key={i} cx={cxp} cy={cyp} r={Math.max(4, r)} fill={fill} fillOpacity={fillOp} stroke={stroke} strokeWidth="1.6" strokeDasharray={el.sign < 0 ? '3 2' : undefined} />;
            }
            const rw = el.width * sUniform;
            const rh = el.height * sUniform;
            return <rect key={i} x={cxp - rw / 2} y={cyp - rh / 2} width={Math.max(6, rw)} height={Math.max(6, rh)} fill={fill} fillOpacity={fillOp} stroke={stroke} strokeWidth="1.6" />;
          })}

          {/* Centroid Marker */}
          <circle cx={sx(xBar)} cy={sy(yBar)} r="5" fill="#F59E0B" stroke="#1B1C20" strokeWidth="1.5" />
          <line x1={sx(xBar) - 10} y1={sy(yBar)} x2={sx(xBar) + 10} y2={sy(yBar)} stroke="#F59E0B" strokeWidth="1.2" />
          <line x1={sx(xBar)} y1={sy(yBar) - 10} x2={sx(xBar)} y2={sy(yBar) + 10} stroke="#F59E0B" strokeWidth="1.2" />
          <text x={sx(xBar) + 8} y={sy(yBar) - 8} fill="#FCD34D" fontSize="10" fontFamily="JetBrains Mono, monospace">
            C({fmtEng(xBar, 3)}, {fmtEng(yBar, 3)})
          </text>
        </svg>
      );
    }

    if (kind === 'circuit') {
      const topology = String(data.topology || 'series');
      const resistors = (data.resistors as number[]) || [100, 220];
      const rUnit = String(data.rUnit || 'Ω');
      const vs = Number(data.vs || 12);
      const vUnit = String(data.vUnit || 'V');
      const rsVal = Number(data.comboSeriesR1 || 100);

      return (
        <svg viewBox="0 0 460 175" className="w-full max-w-[480px] h-auto" role="img" aria-label="Circuit topology schematic">
          {/* Voltage source */}
          <circle cx="52" cy="88" r="18" fill="#202226" stroke="#F59E0B" strokeWidth="2" />
          <text x="52" y="84" textAnchor="middle" fill="#FCD34D" fontSize="11" fontWeight="bold">+</text>
          <text x="52" y="99" textAnchor="middle" fill="#FCD34D" fontSize="11" fontWeight="bold">−</text>
          <text x="52" y="124" textAnchor="middle" fill="#FCD34D" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
            {vs} {vUnit}
          </text>

          {topology === 'series' && (
            <g>
              <polyline points="52,70 52,36 410,36 410,140 52,140 52,106" fill="none" stroke="#1685F8" strokeWidth="1.8" />
              {resistors.slice(0, 5).map((r, i) => {
                const rx = 105 + i * 62;
                return (
                  <g key={i}>
                    <rect x={rx} y="26" width="44" height="20" rx="2" fill="#202226" stroke="#1685F8" strokeWidth="1.8" />
                    <text x={rx + 22} y="40" textAnchor="middle" fill="#E8E9EC" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                      R{i + 1}
                    </text>
                    <text x={rx + 22} y="62" textAnchor="middle" fill="#92959D" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                      {r}{rUnit}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {topology === 'parallel' && (
            <g>
              <line x1="52" y1="70" x2="52" y2="34" stroke="#1685F8" strokeWidth="1.8" />
              <line x1="52" y1="106" x2="52" y2="142" stroke="#1685F8" strokeWidth="1.8" />
              <line x1="52" y1="34" x2={125 + Math.min(resistors.length, 4) * 76} y2="34" stroke="#1685F8" strokeWidth="1.8" />
              <line x1="52" y1="142" x2={125 + Math.min(resistors.length, 4) * 76} y2="142" stroke="#1685F8" strokeWidth="1.8" />
              {resistors.slice(0, 4).map((r, i) => {
                const bx = 130 + i * 76;
                return (
                  <g key={i}>
                    <line x1={bx} y1="34" x2={bx} y2="142" stroke="#1685F8" strokeWidth="1.6" />
                    <rect x={bx - 16} y="66" width="32" height="44" rx="2" fill="#202226" stroke="#1685F8" strokeWidth="1.8" />
                    <text x={bx} y="85" textAnchor="middle" fill="#E8E9EC" fontSize="9.5" fontFamily="JetBrains Mono, monospace">R{i + 1}</text>
                    <text x={bx} y="100" textAnchor="middle" fill="#B4B7C0" fontSize="9" fontFamily="JetBrains Mono, monospace">{r}{rUnit}</text>
                  </g>
                );
              })}
            </g>
          )}

          {topology === 'combo_series_parallel' && (
            <g>
              <line x1="52" y1="70" x2="52" y2="34" stroke="#1685F8" strokeWidth="1.8" />
              <line x1="52" y1="106" x2="52" y2="142" stroke="#1685F8" strokeWidth="1.8" />
              <line x1="52" y1="34" x2="380" y2="34" stroke="#1685F8" strokeWidth="1.8" />
              <line x1="52" y1="142" x2="380" y2="142" stroke="#1685F8" strokeWidth="1.8" />
              <rect x="96" y="24" width="52" height="20" rx="2" fill="#202226" stroke="#F59E0B" strokeWidth="1.8" />
              <text x="122" y="38" textAnchor="middle" fill="#FCD34D" fontSize="9.5" fontFamily="JetBrains Mono, monospace">Rs={rsVal}</text>
              {resistors.slice(0, 3).map((r, i) => {
                const bx = 210 + i * 74;
                return (
                  <g key={i}>
                    <line x1={bx} y1="34" x2={bx} y2="142" stroke="#1685F8" strokeWidth="1.6" />
                    <rect x={bx - 16} y="66" width="32" height="44" rx="2" fill="#202226" stroke="#1685F8" strokeWidth="1.8" />
                    <text x={bx} y="86" textAnchor="middle" fill="#E8E9EC" fontSize="9.5" fontFamily="JetBrains Mono, monospace">Rp{i + 1}</text>
                    <text x={bx} y="100" textAnchor="middle" fill="#B4B7C0" fontSize="9" fontFamily="JetBrains Mono, monospace">{r}{rUnit}</text>
                  </g>
                );
              })}
            </g>
          )}
        </svg>
      );
    }

    if (kind === 'heat_wall') {
      const t1 = Number(data.t1 || 0);
      const ts1 = Number(data.ts1 || 0);
      const ts2 = Number(data.ts2 || 0);
      const t2 = Number(data.t2 || 0);
      const tUnit = String(data.tUnit || '°C');
      return (
        <svg viewBox="0 0 380 165" className="w-full max-w-[400px] h-auto" role="img" aria-label="Composite thermal resistance wall diagram">
          <rect x="132" y="26" width="116" height="106" fill="#B4B7C0" fillOpacity="0.14" stroke="#B4B7C0" strokeWidth="2" />
          <polyline points="40,42 132,62 248,104 340,122" fill="none" stroke="#F59E0B" strokeWidth="2.4" />
          <circle cx="132" cy="62" r="4" fill="#F59E0B" />
          <circle cx="248" cy="104" r="4" fill="#F59E0B" />
          <text x="48" y="34" fill="#FCA5A5" fontSize="10" fontFamily="JetBrains Mono, monospace">T∞1={t1}{tUnit}</text>
          <text x="132" y="52" textAnchor="middle" fill="#FCD34D" fontSize="10" fontFamily="JetBrains Mono, monospace">Ts1={ts1}{tUnit}</text>
          <text x="248" y="94" textAnchor="middle" fill="#FCD34D" fontSize="10" fontFamily="JetBrains Mono, monospace">Ts2={ts2}{tUnit}</text>
          <text x="330" y="138" textAnchor="end" fill="#B4B7C0" fontSize="10" fontFamily="JetBrains Mono, monospace">T∞2={t2}{tUnit}</text>
          <text x="190" y="152" textAnchor="middle" fill="#92959D" fontSize="10" fontFamily="JetBrains Mono, monospace">
            Wall L = {String(data.thickness)} {String(data.lUnit)}
          </text>
        </svg>
      );
    }

    if (kind === 'shaft_torsion') {
      const isHollow = Boolean(data.isHollow);
      const doVal = String(data.doVal || 40);
      const diVal = String(data.diVal || 20);
      const dUnit = String(data.dUnit || 'mm');
      return (
        <svg viewBox="0 0 390 155" className="w-full max-w-[400px] h-auto" role="img" aria-label="Shaft torsion schematic">
          <rect x="65" y="42" width="215" height="66" rx="4" fill="#22C55E" fillOpacity="0.14" stroke="#22C55E" strokeWidth="2" />
          <ellipse cx="280" cy="75" rx="18" ry="33" fill="#202226" stroke="#22C55E" strokeWidth="2" />
          {isHollow && <ellipse cx="280" cy="75" rx="9" ry="17" fill="#1B1C20" stroke="#1685F8" strokeWidth="1.5" strokeDasharray="3 2" />}
          <line x1="40" y1="75" x2="315" y2="75" stroke="#3F424A" strokeDasharray="5 3" strokeWidth="1.2" />
          <path d="M 304 42 A 22 36 0 0 1 304 108" fill="none" stroke="#F59E0B" strokeWidth="2" />
          <text x="378" y="30" textAnchor="end" fill="#FCD34D" fontSize="10" fontFamily="JetBrains Mono, monospace">T = {String(data.torque || '')}</text>
          <text x="172" y="132" textAnchor="middle" fill="#92959D" fontSize="10" fontFamily="JetBrains Mono, monospace">
            Do = {doVal} {dUnit}{isHollow ? `, Di = ${diVal} ${dUnit}` : ''}
          </text>
        </svg>
      );
    }

    // 3D Vector Projection
    const fx = Number(data.fx || 0);
    const fy = Number(data.fy || 0);
    const fz = Number(data.fz || 0);
    const u = String(data.unit || '');
    const maxC = Math.max(1e-6, Math.hypot(fx, fy, fz));
    // Isometric projection: x right-down, y right-up, z straight up
    const ox = 150, oy = 115;
    const vx = ox + ((fx / maxC) * 75 - (fy / maxC) * 48);
    const vy = oy - ((fz / maxC) * 75 - (fy / maxC) * 28 - (fx / maxC) * 20);
    return (
      <svg viewBox="0 0 320 175" className="w-full max-w-[340px] h-auto" role="img" aria-label="3D vector schematic">
        <line x1={ox} y1={oy} x2={ox + 85} y2={oy + 22} stroke="#3F424A" strokeWidth="1.2" />
        <line x1={ox} y1={oy} x2={ox - 58} y2={oy + 32} stroke="#3F424A" strokeWidth="1.2" />
        <line x1={ox} y1={oy} x2={ox} y2={24} stroke="#3F424A" strokeWidth="1.2" />
        <text x={ox + 90} y={oy + 26} fill="#92959D" fontSize="10">X</text>
        <text x={ox - 68} y={oy + 36} fill="#92959D" fontSize="10">Y</text>
        <text x={ox - 5} y={18} fill="#92959D" fontSize="10">Z</text>
        <line x1={ox} y1={oy} x2={vx} y2={vy} stroke="#1685F8" strokeWidth="2.5" />
        <circle cx={vx} cy={vy} r="4" fill="#F59E0B" />
        <text x="160" y="164" textAnchor="middle" fill="#B4B7C0" fontSize="10" fontFamily="JetBrains Mono, monospace">
          ({fmtEng(fx, 3)}, {fmtEng(fy, 3)}, {fmtEng(fz, 3)}) {u}
        </text>
      </svg>
    );
  };

  return (
    <div className="cad-well rounded-lg p-3.5 flex flex-col items-center gap-2" data-testid="engineering-schematic">
      {renderSvg()}
      {caption && (
        <div className="text-[11px] font-math-mono text-[#92959D] text-center">{caption}</div>
      )}
    </div>
  );
};
