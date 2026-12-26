import { CONSTANTS } from '../shared/engineeringCore';
import { EngineeringCalculationResult } from '../shared/types';
import {
  assertNonNegative,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateFluidMechanics(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'pipe_flow');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  if (mode === 'hydrostatic') {
    const rho = assertPositive(toSI(Number(input.density), input.densityUnit || 'kg/m^3', 'Fluid density ρ'), 'ρ');
    const h = assertNonNegative(toSI(Number(input.depth), input.lengthUnit || 'm', 'Depth h'), 'h');
    const p0 = Number.isFinite(Number(input.pSurface)) ? toSI(Number(input.pSurface), input.pressureUnit || 'kPa', 'Surface pressure P₀') : 101325;
    const g = CONSTANTS.G0;
    const pGauge = rho * g * h;
    const pAbs = p0 + pGauge;
    const pM = makeMetric('p_abs', 'Absolute Pressure P_abs', pAbs, 'kPa', { isPrimary: true, dimensionKey: 'pressure' });
    return {
      toolId: 'fluid_mechanics',
      discipline: 'thermodynamics',
      modeId: mode,
      modeLabel: 'Hydrostatic Pressure (P = P₀ + ρgh)',
      formulaTitle: 'Hydrostatic Fluid Pressure',
      formulaLatex: 'P = P_0 + \\rho g h',
      formulaPlain: 'P_abs = P₀ + ρ·g·h',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('p_gauge', 'Gauge Pressure ρgh', pGauge, 'kPa', { dimensionKey: 'pressure' }),
        makeMetric('p_bar', 'Absolute Pressure (bar)', pAbs, 'bar', { dimensionKey: 'pressure' }),
      ],
      steps: [
        makeStep(1, 'Compute Hydrostatic Head Pressure', 'ΔP = ρ·g·h', 'Constant-density incompressible fluid column.', `ΔP = ${fmtEng(rho)} × ${CONSTANTS.G0} × ${fmtEng(h)} = ${fmtEng(pGauge / 1000)} kPa`),
      ],
      warnings,
      assumptions: ['Incompressible static fluid with uniform density ρ and g₀ = 9.80665 m/s².'],
      references: ['Çengel & Cimbala, Fluid Mechanics (Ch. 3).'],
      timestamp: now,
    };
  }

  if (mode === 'bernoulli') {
    const rho = assertPositive(toSI(Number(input.density), input.densityUnit || 'kg/m^3', 'Density ρ'), 'ρ');
    const p1 = toSI(Number(input.p1), input.pressureUnit || 'kPa', 'Pressure P₁');
    const v1 = toSI(Number(input.v1), input.vUnit || 'm/s', 'Velocity v₁');
    const z1 = toSI(Number(input.z1), input.lengthUnit || 'm', 'Elevation z₁');
    const v2 = toSI(Number(input.v2), input.vUnit || 'm/s', 'Velocity v₂');
    const z2 = toSI(Number(input.z2), input.lengthUnit || 'm', 'Elevation z₂');
    const hLoss = Number.isFinite(Number(input.hLoss)) ? assertNonNegative(Number(input.hLoss), 'Head loss h_L (m)') : 0;
    const g = CONSTANTS.G0;

    const head1 = p1 / (rho * g) + (v1 * v1) / (2 * g) + z1;
    const p2 = rho * g * (head1 - (v2 * v2) / (2 * g) - z2 - hLoss);
    const pM = makeMetric('p2', 'Downstream Pressure P₂', p2, 'kPa', { isPrimary: true, dimensionKey: 'pressure' });
    return {
      toolId: 'fluid_mechanics',
      discipline: 'thermodynamics',
      modeId: mode,
      modeLabel: 'Bernoulli Energy Equation',
      formulaTitle: 'Extended Bernoulli Equation',
      formulaLatex: '\\frac{P_1}{\\rho g}+\\frac{v_1^2}{2g}+z_1 = \\frac{P_2}{\\rho g}+\\frac{v_2^2}{2g}+z_2+h_L',
      formulaPlain: 'P₁/ρg + v₁²/2g + z₁ = P₂/ρg + v₂²/2g + z₂ + h_L',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('dp', 'Pressure Change ΔP = P₂−P₁', p2 - p1, 'kPa', { dimensionKey: 'pressure' }),
        makeMetric('h1', 'Total Upstream Head H₁', head1, 'm', { dimensionKey: 'length' }),
        makeMetric('h2', 'Total Downstream Head H₂', head1 - hLoss, 'm', { dimensionKey: 'length' }),
      ],
      steps: [
        makeStep(1, 'Compute Upstream Total Head', 'H₁ = P₁/ρg + v₁²/2g + z₁', 'Sum static, dynamic, and elevation heads.', `H₁ = ${fmtEng(head1)} m`),
        makeStep(2, 'Solve Downstream Pressure P₂', 'P₂ = ρg(H₁ − v₂²/2g − z₂ − h_L)', 'Subtract dynamic, elevation, and friction heads.', `P₂ = ${pM.formatted}`),
      ],
      warnings: p2 < 0 ? ['Computed absolute pressure P₂ is negative — check cavitation or datum/loss values!'] : warnings,
      assumptions: ['Steady, incompressible flow along a streamline.'],
      references: ['Çengel & Cimbala, Fluid Mechanics (Ch. 5).'],
      timestamp: now,
    };
  }

  // pipe_flow (continuity + Reynolds + Darcy-Weisbach via Haaland approximation + minor loss K)
  const rho = assertPositive(toSI(Number(input.density), input.densityUnit || 'kg/m^3', 'Density ρ'), 'ρ');
  const mu = assertPositive(toSI(Number(input.viscosity), input.viscUnit || 'Pa*s', 'Dynamic viscosity μ'), 'μ');
  const D = assertPositive(toSI(Number(input.diameter), input.diamUnit || 'mm', 'Pipe inner diameter D'), 'D');
  const L = assertPositive(toSI(Number(input.length), input.lengthUnit || 'm', 'Pipe length L'), 'L');
  const Q = assertPositive(toSI(Number(input.flowRate), input.flowUnit || 'm^3/s', 'Flow rate Q'), 'Q');
  const epsMm = Number.isFinite(Number(input.roughnessMm)) && Number(input.roughnessMm) >= 0 ? Number(input.roughnessMm) : 0;
  const Kminor = Number.isFinite(Number(input.kMinor)) && Number(input.kMinor) >= 0 ? Number(input.kMinor) : 0;

  const A = (Math.PI * D * D) / 4;
  const v = Q / A;
  const mDot = rho * Q;
  const Re = (rho * v * D) / mu;
  const relRough = (epsMm / 1000) / D;
  let f = 0;
  let regime = 'Laminar';
  if (Re < 2300) {
    f = 64 / Math.max(Re, 1e-6);
    regime = 'Laminar (Re < 2300)';
  } else {
    regime = Re <= 4000 ? 'Transitional (2300 ≤ Re ≤ 4000)' : 'Turbulent (Re > 4000)';
    // Haaland explicit approximation to Colebrook-White equation
    const invSqrtF = -1.8 * Math.log10(Math.pow(relRough / 3.7, 1.11) + 6.9 / Re);
    f = 1 / (invSqrtF * invSqrtF);
    if (Re <= 4000) {
      warnings.push('Flow is in the transitional regime (2300–4000); Darcy friction factor is uncertain between laminar and turbulent bounds.');
    }
  }
  const vHead = (v * v) / (2 * CONSTANTS.G0);
  const hMajor = f * (L / D) * vHead;
  const hMinor = Kminor * vHead;
  const hTotal = hMajor + hMinor;
  const dpTotal = rho * CONSTANTS.G0 * hTotal;

  if (D <= 0) throw new EngineeringValidationError('Diameter must be positive.');

  const pM = makeMetric('dp', 'Total Pressure Drop ΔP', dpTotal, 'kPa', { isPrimary: true, dimensionKey: 'pressure' });
  return {
    toolId: 'fluid_mechanics',
    discipline: 'thermodynamics',
    modeId: mode,
    modeLabel: `Pipe Flow · ${regime}`,
    formulaTitle: 'Darcy-Weisbach Pipe Flow & Reynolds',
    formulaLatex: 'Re=\\frac{\\rho v D}{\\mu}, \\quad h_L=\\left(f\\frac{L}{D}+\\sum K\\right)\\frac{v^2}{2g}',
    formulaPlain: 'Q = Av ; Re = ρvD/μ ; ΔP = ρg·(f·L/D + K)·v²/2g',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('re', 'Reynolds Number Re', Re, '', { alreadyInUnit: true }),
      makeMetric('f', 'Darcy Friction Factor f', f, '', { alreadyInUnit: true }),
      makeMetric('v', 'Mean Velocity v', v, 'm/s', { dimensionKey: 'velocity' }),
      makeMetric('mdot', 'Mass Flow ṁ', mDot, 'kg/s', { dimensionKey: 'massFlow' }),
      makeMetric('h_tot', 'Total Head Loss h_L', hTotal, 'm', { dimensionKey: 'length' }),
    ],
    steps: [
      makeStep(1, 'Continuity & Velocity', 'A = πD²/4 ; v = Q/A ; ṁ = ρQ', 'Cross-sectional mean velocity.', `v = ${fmtEng(v)} m/s, ṁ = ${fmtEng(mDot)} kg/s`),
      makeStep(2, 'Reynolds Number & Regime', 'Re = ρvD/μ', regime, `Re = ${fmtEng(Re)}, f = ${fmtEng(f)}`),
      makeStep(3, 'Major + Minor Losses', 'ΔP = ρg(f·L/D + K)·v²/2g', 'Combine wall friction and fitting losses.', `h_major = ${fmtEng(hMajor)} m, h_minor = ${fmtEng(hMinor)} m, ΔP = ${pM.formatted}`),
    ],
    warnings,
    assumptions: [
      'Fully developed steady incompressible Newtonian flow in a circular pipe.',
      Re >= 2300 ? 'APPROXIMATION: Turbulent friction factor f computed via Haaland (1983) explicit formula (±1.5% vs Colebrook-White).' : 'Exact Hagen-Poiseuille laminar friction f = 64/Re.',
    ],
    references: ['Haaland, S. E. (1983), ASME J. Fluids Eng.; Çengel & Cimbala, Fluid Mechanics (Ch. 8).'],
    timestamp: now,
  };
}
