export type CasioModeId =
  | 'calc'
  | 'complex'
  | 'base_n'
  | 'matrix'
  | 'vector'
  | 'stats'
  | 'dist'
  | 'spreadsheet'
  | 'table'
  | 'equation'
  | 'inequality'
  | 'ratio';

export interface CasioModeDef {
  id: CasioModeId;
  key: string;
  title: string;
  shortLabel: string;
  description: string;
}

export const CASIO_MODES: CasioModeDef[] = [
  { id: 'calc', key: '1', title: 'Calculate', shortLabel: 'CALC', description: 'Tính toán thông thường, phân số, đạo hàm, tích phân' },
  { id: 'complex', key: '2', title: 'Complex', shortLabel: 'CMPLX', description: 'Số phức a+bi, mô-đun, acgumen, liên hợp' },
  { id: 'base_n', key: '3', title: 'Base-N', shortLabel: 'BASE', description: 'Chuyển đổi hệ cơ số DEC / HEX / BIN / OCT' },
  { id: 'matrix', key: '4', title: 'Matrix', shortLabel: 'MAT', description: 'Định thức, chuyển vị, nghịch đảo, nhân ma trận' },
  { id: 'vector', key: '5', title: 'Vector', shortLabel: 'VCT', description: 'Tích vô hướng, tích có hướng, độ dài, góc vectơ' },
  { id: 'stats', key: '6', title: 'Statistics', shortLabel: 'STAT', description: 'Thống kê 1 biến: TB, phương sai, độ lệch chuẩn' },
  { id: 'dist', key: '7', title: 'Distribution', shortLabel: 'DIST', description: 'Phân phối chuẩn & Nhị thức (PDF / CDF)' },
  { id: 'spreadsheet', key: '8', title: 'Spreadsheet', shortLabel: 'SHEET', description: 'Bảng tính mini A1..B5 (Sum, Mean)' },
  { id: 'table', key: '9', title: 'Table', shortLabel: 'TABLE', description: 'Lập bảng giá trị hàm số f(x)' },
  { id: 'equation', key: 'A', title: 'Equation/Func', shortLabel: 'EQN', description: 'Hệ PT 2-3 ẩn & PT bậc 2, bậc 3' },
  { id: 'inequality', key: 'B', title: 'Inequality', shortLabel: 'INEQ', description: 'Bất phương trình bậc 2 (ax²+bx+c)' },
  { id: 'ratio', key: 'C', title: 'Ratio', shortLabel: 'RATIO', description: 'Giải tỉ lệ thức A:B = X:D' },
];

export interface CasioConstant {
  code: string;
  symbol: string;
  name: string;
  value: number;
  unit: string;
}

export const CASIO_CONSTANTS: CasioConstant[] = [
  { code: '01', symbol: 'mp', name: 'Khối lượng proton', value: 1.67262192369e-27, unit: 'kg' },
  { code: '02', symbol: 'mn', name: 'Khối lượng neutron', value: 1.67492749804e-27, unit: 'kg' },
  { code: '03', symbol: 'me', name: 'Khối lượng electron', value: 9.1093837015e-31, unit: 'kg' },
  { code: '04', symbol: 'h', name: 'Hằng số Planck', value: 6.62607015e-34, unit: 'J·s' },
  { code: '05', symbol: 'ħ', name: 'Planck rút gọn', value: 1.054571817e-34, unit: 'J·s' },
  { code: '06', symbol: 'c₀', name: 'Tốc độ ánh sáng', value: 299792458, unit: 'm/s' },
  { code: '07', symbol: 'ε₀', name: 'Hằng số điện môi', value: 8.8541878128e-12, unit: 'F/m' },
  { code: '08', symbol: 'μ₀', name: 'Độ từ thẩm chân không', value: 1.25663706212e-6, unit: 'N/A²' },
  { code: '09', symbol: 'e', name: 'Điện tích nguyên tố', value: 1.602176634e-19, unit: 'C' },
  { code: '10', symbol: 'NA', name: 'Hằng số Avogadro', value: 6.02214076e23, unit: 'mol⁻¹' },
  { code: '11', symbol: 'k', name: 'Hằng số Boltzmann', value: 1.380649e-23, unit: 'J/K' },
  { code: '12', symbol: 'R', name: 'Hằng số khí lý tưởng', value: 8.314462618, unit: 'J/(mol·K)' },
  { code: '13', symbol: 'g', name: 'Gia tốc trọng trường', value: 9.80665, unit: 'm/s²' },
  { code: '14', symbol: 'G', name: 'Hằng số hấp dẫn', value: 6.6743e-11, unit: 'N·m²/kg²' },
  { code: '15', symbol: 'σ', name: 'Stefan-Boltzmann', value: 5.670374419e-8, unit: 'W/(m²·K⁴)' },
  { code: '16', symbol: 'F', name: 'Hằng số Faraday', value: 96485.33212, unit: 'C/mol' },
];

export interface CasioConversion {
  code: string;
  label: string;
  factor: number;
  offset?: number;
  type: 'linear' | 'c2f' | 'f2c' | 'c2k' | 'k2c';
}

export const CASIO_CONVERSIONS: CasioConversion[] = [
  { code: '01', label: 'in → cm', factor: 2.54, type: 'linear' },
  { code: '02', label: 'cm → in', factor: 1 / 2.54, type: 'linear' },
  { code: '03', label: 'ft → m', factor: 0.3048, type: 'linear' },
  { code: '04', label: 'm → ft', factor: 1 / 0.3048, type: 'linear' },
  { code: '05', label: 'mile → km', factor: 1.609344, type: 'linear' },
  { code: '06', label: 'km/h → m/s', factor: 1 / 3.6, type: 'linear' },
  { code: '07', label: 'm/s → km/h', factor: 3.6, type: 'linear' },
  { code: '08', label: 'lb → kg', factor: 0.45359237, type: 'linear' },
  { code: '09', label: 'atm → Pa', factor: 101325, type: 'linear' },
  { code: '10', label: 'cal → J', factor: 4.184, type: 'linear' },
  { code: '11', label: 'J → cal', factor: 1 / 4.184, type: 'linear' },
  { code: '12', label: 'eV → J', factor: 1.602176634e-19, type: 'linear' },
  { code: '13', label: '°C → °F', factor: 1, type: 'c2f' },
  { code: '14', label: '°F → °C', factor: 1, type: 'f2c' },
  { code: '15', label: '°C → K', factor: 1, type: 'c2k' },
  { code: '16', label: 'K → °C', factor: 1, type: 'k2c' },
];
