import { calculateACDC } from '../electrical/acdc';
import { calculateCableSizing } from '../electrical/cableSizing';
import { calculateSeriesParallel } from '../electrical/circuits';
import { calculateFilters } from '../electrical/filters';
import { calculateImpedance } from '../electrical/impedance';
import { calculateKirchhoff } from '../electrical/kirchhoff';
import { calculateMeshAnalysis } from '../electrical/meshAnalysis';
import { calculateMotor } from '../electrical/motor';
import { calculateNodalAnalysis } from '../electrical/nodalAnalysis';
import { calculateOhmsLaw } from '../electrical/ohmsLaw';
import { calculateElectricalPower } from '../electrical/power';
import { calculateProtection } from '../electrical/protection';
import { calculateThreePhaseAdvanced } from '../electrical/threePhaseAdvanced';
import { calculateTransformer } from '../electrical/transformer';
import { calculateTransientCircuits } from '../electrical/transient';
import { calculateCentroid } from '../mechanics/centroid';
import { calculateForce } from '../mechanics/force';
import { calculateFriction } from '../mechanics/friction';
import { calculateKinematics } from '../mechanics/kinematics';
import { calculateMoment } from '../mechanics/moment';
import { calculateMomentOfInertia } from '../mechanics/momentOfInertia';
import { calculateMomentumImpulse } from '../mechanics/momentumImpulse';
import { calculateRotationalDynamics } from '../mechanics/rotationalDynamics';
import { calculateStatics } from '../mechanics/statics';
import { calculateWorkEnergy } from '../mechanics/workEnergy';
import { calculateBearing } from '../machine_design/bearingCalculator';
import { calculateBeltChainDrive } from '../machine_design/beltChainDrive';
import { calculateClutchBrake } from '../machine_design/clutchBrake';
import { calculateGear } from '../machine_design/gearCalculator';
import { calculatePowerTransmission } from '../machine_design/powerTransmission';
import { calculateShaftDesign } from '../machine_design/shaftDesign';
import { calculateSpringDesign } from '../machine_design/springDesign';
import { calculateChemicalEquilibrium } from '../chemical/chemicalEquilibrium';
import { calculateConcentration } from '../chemical/concentration';
import { calculateDilution } from '../chemical/dilution';
import { calculateDistillation } from '../chemical/distillation';
import { calculateEnergyBalance } from '../chemical/energyBalance';
import { calculateGasMixture } from '../chemical/gasMixture';
import { calculateMassBalance } from '../chemical/massBalance';
import { calculateReactionKinetics } from '../chemical/reactionKinetics';
import { calculateReactor } from '../chemical/reactorCalculator';
import { calculateStoichiometry } from '../chemical/stoichiometry';
import { calculateFluidMechanics } from '../thermodynamics/fluidMechanics';
import { calculateGasLaws } from '../thermodynamics/gasLaws';
import { calculateHeatExchanger } from '../thermodynamics/heatExchanger';
import { calculateHeatTransfer } from '../thermodynamics/heatTransfer';
import { calculatePumpsTurbines } from '../thermodynamics/pumpsTurbines';
import { calculateRefrigerationHVAC } from '../thermodynamics/refrigerationHvac';
import { calculateThermoCycle } from '../thermodynamics/thermoCycles';
import { calculateThermoProperties } from '../thermodynamics/thermoProperties';
import { getSchemaDefaultState } from './formSchemas';
import { enrichEngineeringResultWithSymbolics } from './symbolicEngine';
import { EngineeringCalculationResult, EngineeringToolId } from './types';

export type AnyToolFormState = Record<string, any>;

const NON_NUMERIC_KEYS = new Set([
  'mode',
  'compInputKind',
  'simpleShape',
  'sectionShape',
  'areaOrMassKind',
  'massBody',
  'ampSource',
  'freqOrPeriodKind',
  'pfType',
  'threePhaseConn',
  'rankineSubMode',
  'customName',
  'kind',
  'unitId',
  'unit',
  'supportType',
  'topology',
  'substanceId',
  'cycleType',
  'conductor',
  'phaseSystem',
  'material',
]);

function toNumericOrNaN(val: unknown): number {
  if (val === '' || val === null || val === undefined) return Number.NaN;
  const num = Number(val);
  return Number.isFinite(num) ? num : Number.NaN;
}

function sanitizeStateForSolver(state: AnyToolFormState): AnyToolFormState {
  const out: AnyToolFormState = {};

  for (const [key, val] of Object.entries(state)) {
    if (NON_NUMERIC_KEYS.has(key) || key.endsWith('Unit') || key.startsWith('unit')) {
      out[key] = val;
      continue;
    }

    if (key === 'freeMoments2D' && Array.isArray(val)) {
      out[key] = val
        .filter((item) => item !== '' && item !== null && item !== undefined)
        .map((item) => toNumericOrNaN(item));
      continue;
    }

    if (key === 'freeMoments3D' && Array.isArray(val)) {
      out[key] = val
        .filter((item) => item && (item.mx !== '' || item.my !== '' || item.mz !== ''))
        .map((item) => ({
          mx: toNumericOrNaN(item.mx),
          my: toNumericOrNaN(item.my),
          mz: toNumericOrNaN(item.mz),
        }));
      continue;
    }

    if (key === 'loads' && Array.isArray(val)) {
      out[key] = val.map((ld) => {
        if (!ld || typeof ld !== 'object') return ld;
        const kind = ld.kind;
        const next: Record<string, any> = { ...ld };
        if ('magnitude' in next) next.magnitude = toNumericOrNaN(next.magnitude);
        if ('value1' in next) next.value1 = toNumericOrNaN(next.value1);
        if ('value2' in next) {
          next.value2 =
            kind === 'uvl'
              ? toNumericOrNaN(next.value2)
              : next.value2 === ''
              ? undefined
              : toNumericOrNaN(next.value2);
        }
        if ('posA' in next) next.posA = toNumericOrNaN(next.posA);
        if ('posB' in next) {
          next.posB =
            kind === 'udl' || kind === 'uvl'
              ? toNumericOrNaN(next.posB)
              : next.posB === ''
              ? undefined
              : toNumericOrNaN(next.posB);
        }
        return next;
      });
      continue;
    }

    if (key === 'elements2D' && Array.isArray(val)) {
      out[key] = val.map((el) => {
        if (!el || typeof el !== 'object') return el;
        const isCircular = el.kind === 'circle' || el.kind === 'semicircle';
        const w = toNumericOrNaN(el.width);
        return {
          ...el,
          width: w,
          height: isCircular ? w : toNumericOrNaN(el.height),
          cx: toNumericOrNaN(el.cx),
          cy: toNumericOrNaN(el.cy),
        };
      });
      continue;
    }

    if (Array.isArray(val)) {
      out[key] = val.map((item) => {
        if (item !== null && typeof item === 'object') {
          const mappedObj: Record<string, any> = {};
          for (const [subK, subV] of Object.entries(item)) {
            mappedObj[subK] =
              NON_NUMERIC_KEYS.has(subK) || subK === 'sign'
                ? subK === 'sign'
                  ? Number(subV)
                  : subV
                : toNumericOrNaN(subV);
          }
          return mappedObj;
        }
        return toNumericOrNaN(item);
      });
      continue;
    }

    out[key] = toNumericOrNaN(val);
  }

  return out;
}

export function getDefaultToolState(toolId: EngineeringToolId): AnyToolFormState {
  const schemaDef = getSchemaDefaultState(toolId);
  if (schemaDef) return schemaDef;

  switch (toolId) {
    case 'force':
      return {
        mass: '',
        massUnit: 'kg',
        accel: '',
        accelUnit: 'm/s^2',
        force: '',
        forceUnit: 'N',
        outputForceUnit: 'N',
        outputMassUnit: 'kg',
        outputAccelUnit: 'm/s^2',
        compInputKind: 'angles',
        thetaXDeg: '',
        thetaYDeg: '',
        thetaZDeg: '',
        fx: '',
        fy: '',
        fz: '',
      };
    case 'moment':
      return {
        force: '',
        forceUnit: 'N',
        distance: '',
        lengthUnit: 'm',
        angleDeg: '',
        moment: '',
        momentUnit: 'N*m',
        outputMomentUnit: 'N*m',
        rx: '',
        ry: '',
        rz: '',
        px: '',
        py: '',
        pz: '',
        ox: '',
        oy: '',
        oz: '',
        fx: '',
        fy: '',
        fz: '',
      };
    case 'statics':
      return {
        forceUnit: 'kN',
        lengthUnit: 'm',
        momentUnit: 'kN*m',
        lineLoadUnit: 'kN/m',
        forces2D: [{ fx: '', fy: '', x: '', y: '' }],
        freeMoments2D: [''],
        forces3D: [{ fx: '', fy: '', fz: '', x: '', y: '', z: '' }],
        freeMoments3D: [],
        spanLength: '',
        supportAPos: '',
        supportBPos: '',
        loads: [{ kind: 'point', magnitude: '', posA: '', posB: '' }],
      };
    case 'centroid':
      return {
        lengthUnit: 'mm',
        massUnit: 'kg',
        simpleShape: 'rectangle',
        dimA: '',
        dimB: '',
        elements2D: [{ kind: 'rectangle', sign: 1, width: '', height: '', cx: '', cy: '' }],
        masses3D: [{ mass: '', x: '', y: '', z: '' }],
      };
    case 'moment_of_inertia':
      return {
        lengthUnit: 'mm',
        massUnit: 'kg',
        inertiaAreaUnit: 'cm^4',
        sectionShape: 'i_beam',
        b: '',
        h: '',
        tf: '',
        tw: '',
        icValue: '',
        icUnit: 'cm^4',
        areaOrMass: '',
        areaOrMassKind: 'area',
        areaUnit: 'cm^2',
        offsetD: '',
        elements2D: [{ kind: 'rectangle', sign: 1, width: '', height: '', cx: '', cy: '' }],
        massBody: 'solid_cylinder',
        massVal: '',
        dim1: '',
        dim2: '',
      };
    case 'ohms_law':
      return {
        voltage: '',
        voltageUnit: 'V',
        current: '',
        currentUnit: 'mA',
        resistance: '',
        resistanceUnit: 'Ω',
        power: '',
        powerUnit: 'W',
      };
    case 'series_parallel':
      return {
        supplyVoltage: '',
        voltageUnit: 'V',
        resistanceUnit: 'Ω',
        currentUnit: 'mA',
        powerUnit: 'W',
        resistors: ['', ''],
        comboSeriesR1: '',
        comboParallelBranch: ['', ''],
      };
    case 'ac_dc':
      return {
        ampSource: 'rms',
        amplitudeVal: '',
        voltageUnit: 'V',
        freqOrPeriodKind: 'freq',
        frequency: '',
        freqUnit: 'Hz',
        period: '',
        timeUnit: 'ms',
        phaseDeg: '',
        vRms: '',
        iRms: '',
        currentUnit: 'A',
        phaseDiffDeg: '',
        dcVoltage: '',
        dcCurrent: '',
        duration: '',
      };
    case 'impedance':
      return {
        resistance: '',
        resistanceUnit: 'Ω',
        inductance: '',
        inductanceUnit: 'mH',
        capacitance: '',
        capacitanceUnit: 'μF',
        frequency: '',
        freqUnit: 'Hz',
      };
    case 'electrical_power':
      return {
        voltage: '',
        voltageUnit: 'V',
        current: '',
        currentUnit: 'A',
        activePower: '',
        powerUnit: 'kW',
        powerFactor: '',
        pfType: 'lagging',
        threePhaseConn: 'wye',
      };
    case 'gas_laws':
      return {
        p1: '',
        p2: '',
        pressureUnit: 'kPa',
        v1: '',
        v2: '',
        volumeUnit: 'L',
        n: '',
        amountUnit: 'mol',
        t1: '',
        t2: '',
        tempUnit: '°C',
      };
    case 'thermo_properties':
      return {
        pressure: '',
        pressureUnit: 'kPa',
        temperature: '',
        tempUnit: '°C',
        qualityX: '',
        customName: '',
        customMolarMassGPerMol: '',
        customCpKJPerKgK: '',
      };
    case 'heat_transfer':
      return {
        area: '',
        areaUnit: 'm^2',
        temp1: '',
        temp2: '',
        tempUnit: '°C',
        thickness: '',
        lengthUnit: 'mm',
        thermalK: '',
        convectionH: '',
        emissivity: '',
        hInside: '',
        hOutside: '',
      };
    case 'thermo_cycles':
      return {
        tempUnit: 'K',
        pressureUnit: 'kPa',
        energyUnit: 'kJ',
        tHot: '',
        tCold: '',
        qInCarnot: '',
        t1: '',
        p1: '',
        compressionRatio: '',
        gamma: '',
        cvKJPerKgK: '',
        cpKJPerKgK: '',
        qInSpecificKJPerKg: '',
        cutoffRatio: '',
        rankineSubMode: 'steam_anchor',
        pBoilerKPa: '',
        pCondenserKPa: '',
        h1: '',
        h2: '',
        h3: '',
        h4: '',
      };
    default:
      return {};
  }
}

export function executeEngineeringTool(
  toolId: EngineeringToolId,
  modeId: string,
  state: AnyToolFormState,
  symbolicDrafts: Record<string, string> = {}
): EngineeringCalculationResult {
  const cleanState = sanitizeStateForSolver(state);
  const rawResult = runRawEngineeringTool(toolId, modeId, cleanState);
  return enrichEngineeringResultWithSymbolics(toolId, modeId, state, symbolicDrafts, rawResult);
}

function runRawEngineeringTool(
  toolId: EngineeringToolId,
  modeId: string,
  cleanState: AnyToolFormState
): EngineeringCalculationResult {
  switch (toolId) {
    // Mechanics (10)
    case 'force':
      return calculateForce({ ...(cleanState as any), mode: modeId });
    case 'moment':
      return calculateMoment({ ...(cleanState as any), mode: modeId });
    case 'statics':
      return calculateStatics({ ...(cleanState as any), mode: modeId });
    case 'centroid':
      return calculateCentroid({ ...(cleanState as any), mode: modeId });
    case 'moment_of_inertia':
      return calculateMomentOfInertia({ ...(cleanState as any), mode: modeId });
    case 'kinematics':
      return calculateKinematics({ ...(cleanState as any), mode: modeId });
    case 'work_energy':
      return calculateWorkEnergy({ ...(cleanState as any), mode: modeId });
    case 'momentum_impulse':
      return calculateMomentumImpulse({ ...(cleanState as any), mode: modeId });
    case 'friction':
      return calculateFriction({ ...(cleanState as any), mode: modeId });
    case 'rotational_dynamics':
      return calculateRotationalDynamics({ ...(cleanState as any), mode: modeId });

    // Electrical & Electronics (15)
    case 'ohms_law':
      return calculateOhmsLaw({ ...(cleanState as any), mode: modeId });
    case 'series_parallel':
      return calculateSeriesParallel({ ...(cleanState as any), topology: modeId });
    case 'ac_dc':
      return calculateACDC({ ...(cleanState as any), mode: modeId });
    case 'impedance':
      return calculateImpedance({ ...(cleanState as any), topology: modeId });
    case 'electrical_power':
      return calculateElectricalPower({ ...(cleanState as any), mode: modeId });
    case 'kirchhoff_laws':
      return calculateKirchhoff({ ...(cleanState as any), mode: modeId });
    case 'nodal_analysis':
      return calculateNodalAnalysis({ ...(cleanState as any), mode: modeId });
    case 'mesh_analysis':
      return calculateMeshAnalysis({ ...(cleanState as any), mode: modeId });
    case 'transient_circuits':
      return calculateTransientCircuits({ ...(cleanState as any), mode: modeId });
    case 'transformer':
      return calculateTransformer({ ...(cleanState as any), mode: modeId });
    case 'filters':
      return calculateFilters({ ...(cleanState as any), mode: modeId });
    case 'three_phase_advanced':
      return calculateThreePhaseAdvanced({ ...(cleanState as any), mode: modeId });
    case 'motor_calculator':
      return calculateMotor({ ...(cleanState as any), mode: modeId });
    case 'cable_sizing':
      return calculateCableSizing({ ...(cleanState as any), mode: modeId });
    case 'electrical_protection':
      return calculateProtection({ ...(cleanState as any), mode: modeId });

    // Thermodynamics (8)
    case 'gas_laws':
      return calculateGasLaws({ ...(cleanState as any), mode: modeId });
    case 'thermo_properties':
      return calculateThermoProperties({ ...(cleanState as any), substanceId: modeId });
    case 'heat_transfer':
      return calculateHeatTransfer({ ...(cleanState as any), mode: modeId });
    case 'thermo_cycles':
      return calculateThermoCycle({ ...(cleanState as any), cycleType: modeId });
    case 'fluid_mechanics':
      return calculateFluidMechanics({ ...(cleanState as any), mode: modeId });
    case 'pumps_turbines':
      return calculatePumpsTurbines({ ...(cleanState as any), mode: modeId });
    case 'heat_exchanger':
      return calculateHeatExchanger({ ...(cleanState as any), mode: modeId });
    case 'refrigeration_hvac':
      return calculateRefrigerationHVAC({ ...(cleanState as any), mode: modeId });

    // Machine Design (7)
    case 'shaft_design':
      return calculateShaftDesign({ ...(cleanState as any), mode: modeId });
    case 'gear_calculator':
      return calculateGear({ ...(cleanState as any), mode: modeId });
    case 'bearing_calculator':
      return calculateBearing({ ...(cleanState as any), mode: modeId });
    case 'spring_design':
      return calculateSpringDesign({ ...(cleanState as any), mode: modeId });
    case 'belt_chain_drive':
      return calculateBeltChainDrive({ ...(cleanState as any), mode: modeId });
    case 'clutch_brake':
      return calculateClutchBrake({ ...(cleanState as any), mode: modeId });
    case 'power_transmission':
      return calculatePowerTransmission({ ...(cleanState as any), mode: modeId });

    // Chemical Engineering (10)
    case 'stoichiometry':
      return calculateStoichiometry({ ...(cleanState as any), mode: modeId });
    case 'mass_balance':
      return calculateMassBalance({ ...(cleanState as any), mode: modeId });
    case 'energy_balance':
      return calculateEnergyBalance({ ...(cleanState as any), mode: modeId });
    case 'concentration':
      return calculateConcentration({ ...(cleanState as any), mode: modeId });
    case 'dilution':
      return calculateDilution({ ...(cleanState as any), mode: modeId });
    case 'reaction_kinetics':
      return calculateReactionKinetics({ ...(cleanState as any), mode: modeId });
    case 'chemical_equilibrium':
      return calculateChemicalEquilibrium({ ...(cleanState as any), mode: modeId });
    case 'reactor_calculator':
      return calculateReactor({ ...(cleanState as any), mode: modeId });
    case 'distillation':
      return calculateDistillation({ ...(cleanState as any), mode: modeId });
    case 'gas_mixture':
      return calculateGasMixture({ ...(cleanState as any), mode: modeId });
  }
}
