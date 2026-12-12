export interface StagingCustomsItem {
  id: string;
  itemNumber: string;
  partNumber?: string;
  lineNo: number;
  name: string;
  nameTh?: string;
  type: string;
  classification: 'asset' | 'ms_spare_part' | 'chemical';
  chemicalForm?: 'dry_chemical' | 'liquid_chemical';
  dangerousGoodsType?: 'dangerous_goods' | 'non_dangerous_goods';
  hsCode: string;
  dimensions: string;
  weight: string;
  weightKg: number;
  grossWeightKg?: number;
  quantity: number;
  unit: string;
  originCountry: string;
  dutyRate: string;
  unitPriceUsd?: number;
  priceUsd: number;
  priceThb: number;
  serialNumber?: string;
  pkgType?: string;
  warehouseLocation?: string;
  areaRemark: string;
  isCutOut: boolean;
  isVerified: boolean;
}

export const THB_PER_USD = 33.738;

export function translateCustomsDescriptionToThai(desc: string): string {
  const upper = (desc || '').toUpperCase();
  if (upper.includes('TRANSPORTATION & STORAGE SKID')) return 'แท่นโครงเหล็กสำหรับขนส่งและจัดเก็บอุปกรณ์ขนาด 4.06 นิ้ว';
  if (upper.includes('MAIN FRAME 5 SERIES')) return 'โครงหลักชุดอุปกรณ์ควบคุมแรงดันซีรีส์ 5 ขนาด 4.06 นิ้ว';
  if (upper.includes('TT ASSY')) return 'ชุดดักจับเครื่องมือ (Tool Trap Assembly 4.06" 10K H2S)';
  if (upper.includes('QUICK UNION TEST PLUG')) return 'ชุดปลั๊กทดสอบแรงดันข้อต่อสวมเร็ว (Quick Union Test Plug Assy)';
  if (upper.includes('MANUAL BALL VALVE')) return 'วาล์วบอลชนิดควบคุมด้วยมือ ขนาด 2.00 นิ้ว 10K';
  if (upper.includes('WLV ASSY TRIPLE Q-RAM') || upper.includes('BOP')) return 'ชุดวาล์วป้องกันการระเบิด (Wireline BOP Triple Q-Ram 10K H2S)';
  if (upper.includes('CAGE FOR 4"')) return 'โครงป้องกันสำหรับชุดวาล์ว BOP ขนาด 4 นิ้ว 10K H2S';
  if (upper.includes('LIFTING TEST PLUG')) return 'ปลั๊กยกและทดสอบแรงดันขนาด 0.5 นิ้ว';
  if (upper.includes('MULTICATCH HYDRAULIC TOOL')) return 'ชุดจับเครื่องมือไฮดรอลิกแบบมัลติแคตช์ (Multicatch Tool Catcher)';
  if (upper.includes('QT SUB ASSY')) return 'ชุดข้อต่อทดสอบเร็ว (Quick Test Sub Assembly 4.06" 10K H2S)';
  if (upper.includes('E-LITE')) return 'ชุดควบคุมระบบหัวฉีดและซีลซีรีส์ 5 "E-LITE" 10K';
  if (upper.includes('RISER LUBRICATOR')) return 'ท่อปรับความดันหลุมผลิต (Riser Lubricator 4 1/16" ID 10K)';
  if (upper.includes('WIRELINE CABLE CUTTER')) return 'ชุดตัดสายลวดไวร์ไลน์ฉุกเฉิน (Wireline Cable Cutter)';
  if (upper.includes('BALL CHECK VALVE')) return 'วาล์วกันกลับชนิดบอลสำหรับชุดควบคุมหัวหลุม 4 นิ้ว 10K';
  if (upper.includes('GEASE INJECTION HEAD') || upper.includes('GREASE INJECTION HEAD')) return 'ชุดหัวฉีดจาระบีซีลสายลวดแรงดันสูง (Grease Injection Head 10K)';
  if (upper.includes('PUMP-IN TEE SUB')) return 'ข้อต่อสามทางสำหรับปั๊มอัดสาร (Pump-In Tee Sub 4 1/16")';
  if (upper.includes('SPREADER BEAM')) return 'คานกระจายแรงและชุดยกอุปกรณ์ (Spreader Beam & Lifting Assy)';
  if (upper.includes('OIL TRANSFER PUMP')) return 'ปั๊มถ่ายเทน้ำมันไฮดรอลิก (Oil Transfer Pump)';
  if (upper.includes('CABLE:LOGGING')) return 'สายเคเบิลหยั่งธรณีหุ้มเกราะ ขนาด 0.319 นิ้ว (5,120 เมตร)';
  if (upper.includes('WINCH DRUM')) return 'ชุดดรัมกว้านสลิงพร้อมอุปกรณ์ครบชุด รุ่น WDR-42E';
  if (upper.includes('KIT;TSTG,OSU-PX')) return 'ชุดทดสอบและอะไหล่เกียร์ OSU-PX ขนาด 2.5 นิ้ว 45T';
  if (upper.includes('PRESSURE TEST UNIT')) return 'เครื่องทดสอบแรงดัน 10,000 PSI สำหรับชุดอุปกรณ์หัวหลุม';
  if (upper.includes('PUMP HYDRO TEST')) return 'ปั๊มทดสอบแรงดันไฮโดรสแตติก 10K PSI';
  if (upper.includes('OLIVALS WIRELINE GREASE')) return 'จาระบีซีลสายลวดไวร์ไลน์ (Olivals Wireline Grease Seal 3 ถัง)';
  return `อุปกรณ์ปฏิบัติการงานหลุมปิโตรเลียม (${desc})`;
}

export function inferClassificationFromItem(desc: string, hsCode: string, uom: string): 'asset' | 'ms_spare_part' {
  const d = (desc || '').toUpperCase();
  const u = (uom || '').toUpperCase();
  if (
    d.includes('VALVE') ||
    d.includes('PLUG') ||
    d.includes('GREASE') ||
    d.includes('CABLE:LOGGING') ||
    d.includes('KIT;') ||
    d.includes('TEE SUB') ||
    d.includes('SPARE') ||
    d.includes('PART') ||
    d.includes('IRON PACKAGE') ||
    u === 'MTR' ||
    u === 'DR'
  ) {
    return 'ms_spare_part';
  }
  return 'asset';
}

export function inferTypeFromDescription(desc: string, classification: 'asset' | 'ms_spare_part'): string {
  const d = (desc || '').toUpperCase();
  if (d.includes('PUMP') || d.includes('WINCH') || d.includes('PRESSURE TEST')) return 'Machinery';
  if (d.includes('CUTTER') || d.includes('LIFTING') || d.includes('SPREADER') || d.includes('CAGE')) return 'Tool';
  if (d.includes('GREASE')) return 'Chemical / Hazardous';
  if (d.includes('E-LITE') || d.includes('CABLE:LOGGING')) return 'Electrical / Instrumentation';
  if (classification === 'ms_spare_part') return 'Spare Parts';
  return 'Equipment';
}

// Declaration A010-0-6911-16936 (Exact data from Official กศก.99/1 PDF A0100691116936_27a33287.pdf - 33 Line Items)
export const DECLARATION_16936 = {
  customsDeclarationNumber: 'A010-0-6911-16936',
  refCode: 'DOOK100004233',
  importerName: 'SCHLUMBERGER OVERSEAS S.A.',
  taxId: '0100517000261 Branch: 0000',
  invoiceNumber: 'BL-POSCO-BW1-WL-20261108-02',
  invoiceDate: '08/11/2569',
  vesselName: 'GREATSHIP MANISHA (เรือ) VOY: GMN017',
  importDate: '08/11/2569',
  portOfImport: '6601 ด่านศุลกากรระนอง (ศภ.1)',
  portOfDischarge: '6614 ท่าเรือระนอง (ศภ.1)',
  customsReleasePlace: '6613 เขตปลอดอากร บริษัท เอ็ม เอ็ม ลอจิสติคส์ จำกัด ระนอง',
  originCountry: 'US / FR / TH / MY',
  exportTransitCountry: 'MYANMAR (MM)',
  totalPackages: '2 PACKAGES (TWO PACKAGES ONLY)',
  totalNetWeightKg: 16130.0,
  totalGrossWeightKg: 16130.0,
  cifValueUsd: 269670.90,
  cifValueThb: 9098156.82,
  totalDutyThb: 702860.51,
  customsStatus: 'STATUS=03 (ชำระภาษีและผ่านพิธีการศุลกากรเรียบร้อยแล้ว 10/11/2569)',
  pdfAssetPath: '/assets/aistudio/A0100691116936_27a33287.pdf',
  csvAssetPath: '/assets/aistudio/A0100691116936_19f58f1b.csv'
};

const RAW_16936_ROWS: Array<{
  lineNo: number;
  partNo: string;
  serialNo: string;
  description: string;
  nameTh: string;
  coo: string;
  hsCode: string;
  qty: number;
  uom: string;
  unitPrice: number;
  amount: number;
  netWt: number;
  grossWt: number;
  dutyRate: string;
  dimensions: string;
  pkgType: string;
}> = [
  { lineNo: 1, partNo: 'M90063951-7', serialNo: 'W24110649', description: 'TRANSPORTATION & STORAGE SKID F/ 4.06ID', nameTh: 'โครงเหล็กสำหรับขนย้าย', coo: 'US', hsCode: '73089099', qty: 1, uom: 'EA', unitPrice: 252696.59, amount: 252696.59, netWt: 2000, grossWt: 2000, dutyRate: '10%', dimensions: 'Standard Offshore Skid', pkgType: 'PACKAGES' },
  { lineNo: 2, partNo: 'L-690665-V02', serialNo: 'WSKH10K4.1|W24110649#1', description: 'MAIN FRAME 5 SERIES 4.06', nameTh: 'โครงเหล็กสำหรับบรรจุอุปกรณ์', coo: 'US', hsCode: '73269099', qty: 1, uom: 'EA', unitPrice: 1000, amount: 1000, netWt: 200, grossWt: 200, dutyRate: '10%', dimensions: 'Standard Skid Frame', pkgType: 'PACKAGES' },
  { lineNo: 3, partNo: 'L-972219', serialNo: 'WTTH10K4.1|W24115534#1', description: "TT ASSY 4.06'10K H2S EXTERNA", nameTh: 'เครื่องมือสำหรับใช้กับเครื่องจักรในการขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '82079000', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 100, grossWt: 100, dutyRate: '10%', dimensions: '4.06" 10K Assembly', pkgType: 'PACKAGES' },
  { lineNo: 4, partNo: 'L-971263', serialNo: 'WTPH10K0.5|W24106479#1', description: 'QUICK UNION TEST PLUG ASSY 3', nameTh: 'ปลั๊กอุดทำด้วยเหล็ก', coo: 'US', hsCode: '73269099', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 100, grossWt: 100, dutyRate: '10%', dimensions: 'Standard Plug', pkgType: 'PACKAGES' },
  { lineNo: 5, partNo: '990050700', serialNo: 'WPVH10K2.0|W24100323#8', description: 'MANUAL BALL VALVE, 2.00" FI', nameTh: 'บอลล์วาล์ว', coo: 'US', hsCode: '84818072', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '2.00" 10K Valve', pkgType: 'PACKAGES' },
  { lineNo: 6, partNo: '990050700', serialNo: 'WPVH10K2.0|W24100213#4', description: 'MANUAL BALL VALVE, 2.00" FI', nameTh: 'บอลล์วาล์ว', coo: 'US', hsCode: '84818072', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '2.00" 10K Valve', pkgType: 'PACKAGES' },
  { lineNo: 7, partNo: 'L-972488', serialNo: 'WBTH10K4.1|W25115419#1', description: 'WLV ASSY TRIPLE Q-RAM TEC-C', nameTh: 'วาล์วทำงานด้วยระบบไฮโดรลิกส์ใช้สำหรับเครื่องมือขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '84812090', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4.06" Triple BOP', pkgType: 'PACKAGES' },
  { lineNo: 8, partNo: 'L-690465', serialNo: 'WBCH10K4.1|W24106450A#1', description: 'CAGE FOR 4" 10K H2S TEC BOP', nameTh: 'ตะกร้าเหล็กสำหรับใส่อุปกรณ์ควบคุมแรงดันหัวหลุมเจาะ', coo: 'US', hsCode: '73269099', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '10%', dimensions: '4" BOP Protective Cage', pkgType: 'PACKAGES' },
  { lineNo: 9, partNo: '990044528', serialNo: 'WLPH10K0.5|W24106480#1', description: 'LIFTING TEST PLUG 0.5', nameTh: 'ฝาปิดสำหรับยกและทดสอบแรงดันทำด้วยเหล็ก', coo: 'US', hsCode: '73269099', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '10%', dimensions: '0.5" Lifting Test Plug', pkgType: 'PACKAGES' },
  { lineNo: 10, partNo: '990044528', serialNo: 'WLPH10K0.5|W24106476#1', description: 'LIFTING TEST PLUG 0.5', nameTh: 'ฝาปิดสำหรับยกและทดสอบแรงดันทำด้วยเหล็ก', coo: 'US', hsCode: '73269099', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '10%', dimensions: '0.5" Lifting Test Plug', pkgType: 'PACKAGES' },
  { lineNo: 11, partNo: 'L-981592', serialNo: 'WTCH10K4.1|W24105782#1', description: 'MULTICATCH HYDRAULIC TOOL CA', nameTh: 'อุปกรณ์ติดตั้งเชื่อมชนสำหรับเครื่องมือสำรวจปิโตรเลียม', coo: 'US', hsCode: '82079000', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '10%', dimensions: '4.06" Tool Catcher', pkgType: 'PACKAGES' },
  { lineNo: 12, partNo: 'L-972222', serialNo: 'WQTH10K4.1|W24106007#1', description: "QT SUB ASSY 4.06'E12 10K H2S", nameTh: 'อุปกรณ์สำหรับติดตั้งเครื่องมือกับท่อเจาะสำรวจปิโตรเลียม', coo: 'US', hsCode: '84314300', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4.06" QT Sub', pkgType: 'PACKAGES' },
  { lineNo: 13, partNo: 'L-6901010860-V01', serialNo: 'WGIH10K|W24111107#1', description: '5 SERIES "E-LITE" 3-', nameTh: 'อุปกรณ์ควบคุมการทำงานของเครื่องจักรใช้ในกิจการสำรวจปิโตรเลียม', coo: 'US', hsCode: '85371099', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '10%', dimensions: 'E-Lite 5 Series Unit', pkgType: 'PACKAGES' },
  { lineNo: 14, partNo: 'L-971846E', serialNo: 'WRLH10K4.1|W24105992#6', description: 'RISER LUBRICATOR 4 1/16" ID', nameTh: 'ไรเซอร์ ลูบริเคเตอร์อุปกรณ์สำหรับขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '84314300', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4 1/16" ID Riser Lubricator', pkgType: 'PACKAGES' },
  { lineNo: 15, partNo: 'L-971846E', serialNo: 'WRLH10K4.1|W24105992#5', description: 'RISER LUBRICATOR 4 1/16" ID', nameTh: 'ไรเซอร์ ลูบริเคเตอร์อุปกรณ์สำหรับขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '84314300', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4 1/16" ID Riser Lubricator', pkgType: 'PACKAGES' },
  { lineNo: 16, partNo: 'L-971846E', serialNo: 'WRLH10K4.1|W24105992#4', description: 'RISER LUBRICATOR 4 1/16" ID', nameTh: 'ไรเซอร์ ลูบริเคเตอร์อุปกรณ์สำหรับขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '84314300', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4 1/16" ID Riser Lubricator', pkgType: 'PACKAGES' },
  { lineNo: 17, partNo: 'L-971846E', serialNo: 'WRLH10K4.1|W24105992#3', description: 'RISER LUBRICATOR 4 1/16" ID', nameTh: 'ไรเซอร์ ลูบริเคเตอร์อุปกรณ์สำหรับขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '84314300', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4 1/16" ID Riser Lubricator', pkgType: 'PACKAGES' },
  { lineNo: 18, partNo: 'L-971846E', serialNo: 'WRLH10K4.1|W24105992#2', description: 'RISER LUBRICATOR 4 1/16" ID', nameTh: 'ไรเซอร์ ลูบริเคเตอร์อุปกรณ์สำหรับขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '84314300', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4 1/16" ID Riser Lubricator', pkgType: 'PACKAGES' },
  { lineNo: 19, partNo: 'L-971846E', serialNo: 'WRLH10K4.1|W24105992#1', description: 'RISER LUBRICATOR 4 1/16" ID', nameTh: 'ไรเซอร์ ลูบริเคเตอร์อุปกรณ์สำหรับขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '84314300', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4 1/16" ID Riser Lubricator', pkgType: 'PACKAGES' },
  { lineNo: 20, partNo: 'L-971846E', serialNo: 'WRLH10K4.1|W24105982#2', description: 'RISER LUBRICATOR 4 1/16" ID', nameTh: 'ไรเซอร์ ลูบริเคเตอร์อุปกรณ์สำหรับขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '84314300', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4 1/16" ID Riser Lubricator', pkgType: 'PACKAGES' },
  { lineNo: 21, partNo: 'L-971846E', serialNo: 'WRLH10K4.1|W24105982#1', description: 'RISER LUBRICATOR 4 1/16" ID', nameTh: 'ไรเซอร์ ลูบริเคเตอร์อุปกรณ์สำหรับขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '84314300', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4 1/16" ID Riser Lubricator', pkgType: 'PACKAGES' },
  { lineNo: 22, partNo: 'L-9701007690', serialNo: 'WCCH10K.47|W24109882#1', description: 'WIRELINE CABLE CUTTER CA', nameTh: 'อุปกรณ์ตัดสายไฟ', coo: 'US', hsCode: '82032000', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '10%', dimensions: 'Cable Cutter Assy', pkgType: 'PACKAGES' },
  { lineNo: 23, partNo: 'WBVH10K4.1', serialNo: 'WBVH10K4.1|W24105779#1', description: 'BALL CHECK VALVE FOR WHE 4', nameTh: 'บอลล์เช็ควาล์ว', coo: 'US', hsCode: '84813090', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '4" Ball Check Valve', pkgType: 'PACKAGES' },
  { lineNo: 24, partNo: 'L-971445', serialNo: 'WWSH10K|W24107736#1', description: 'GEASE INJECTION HEAD WITH ST', nameTh: 'หัวฉีดใช้ในงานขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '84798970', qty: 1, uom: 'C62', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: '10K Grease Head Assy', pkgType: 'PACKAGES' },
  { lineNo: 25, partNo: 'L-9701016295', serialNo: 'WPSH10K4.1|W24114976#1', description: 'PUMP-IN TEE SUB 4 1/16"', nameTh: 'ข้อต่อสำหรับทดสอบแรงดัน', coo: 'US', hsCode: '73079990', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '10%', dimensions: '4 1/16" Pump-In Tee', pkgType: 'PACKAGES' },
  { lineNo: 26, partNo: 'L-690613L014', serialNo: 'WSPH10K4.1|W24105997#1', description: 'SPREADER BEAM AND LIFTIN', nameTh: 'คานเหล็กสำหรับใช้ในการขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '73269099', qty: 1, uom: 'EA', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '10%', dimensions: 'Spreader & Lifting Beam', pkgType: 'PACKAGES' },
  { lineNo: 27, partNo: '', serialNo: '', description: 'OIL TRANSFER PUMP', nameTh: 'ปั๊มสูบของเหลว', coo: 'US', hsCode: '84138119', qty: 1, uom: 'C62', unitPrice: 200, amount: 200, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: 'Standard Pump Skid', pkgType: 'PACKAGES' },
  { lineNo: 28, partNo: '', serialNo: 'F121057', description: 'CABLE:LOGGING;ARMD,0.319 IN,XS,5810 LB', nameTh: 'สายเคเบิลสำหรับใช้ในงานขุดเจาะปิโตรเลียม', coo: 'US', hsCode: '85444239', qty: 5120, uom: 'MTR', unitPrice: 0.8, amount: 4096, netWt: 6000, grossWt: 6000, dutyRate: '10%', dimensions: '0.319" x 5,120 m Reel', pkgType: 'PACKAGES' },
  { lineNo: 29, partNo: '', serialNo: 'WDR-42E|249', description: 'ASSY, WINCH DRUM FULLY EQUIPPED, WDR-42E', nameTh: 'แกนเหล็กสำหรับพันเก็บสายเคเบิ้ลที่ใช้ในการขุดเจาะปิโตรเลียม', coo: 'FR', hsCode: '84311019', qty: 1, uom: 'EA', unitPrice: 506.89, amount: 506.89, netWt: 2000, grossWt: 2000, dutyRate: '0%', dimensions: 'WDR-42E Winch Drum', pkgType: 'PACKAGES' },
  { lineNo: 30, partNo: '', serialNo: 'MY026', description: 'KIT;TSTG,OSU-PX UNT,1,2.5IN PITCH 45T 2', nameTh: 'ชิ้นส่วนเหล็กสำหรับวางเคเบิ้ลดรัม', coo: 'FR', hsCode: '84839099', qty: 1, uom: 'EA', unitPrice: 243.5, amount: 243.5, netWt: 200, grossWt: 200, dutyRate: '0%', dimensions: 'OSU-PX Test Kit', pkgType: 'PACKAGES' },
  { lineNo: 31, partNo: '', serialNo: 'WPTS10K#S12019I024', description: 'PRESSURE TEST UNIT FOR 10K psi WHE TESTS', nameTh: 'เครื่องปั๊มแรงดัน', coo: 'US', hsCode: '84249099', qty: 1, uom: 'EA', unitPrice: 1000, amount: 1000, netWt: 30, grossWt: 30, dutyRate: '5%', dimensions: 'Portable 10K Test Unit', pkgType: 'PACKAGES' },
  { lineNo: 32, partNo: '', serialNo: 'SSH10K-PT0018', description: 'Pump Hydro Test 10K Out', nameTh: 'ปั๊มทดสอบแรงดันน้ำ', coo: 'TH', hsCode: '84131920', qty: 1, uom: 'C62', unitPrice: 729.2, amount: 729.2, netWt: 200, grossWt: 200, dutyRate: '5%', dimensions: 'Hydro Test 10K Skid', pkgType: 'PACKAGES' },
  { lineNo: 33, partNo: '', serialNo: '', description: 'OLIVALS WIRELINE GREASE SEAL', nameTh: 'จารบีความหนืดสูง สำหรับป้องกันแรงดันหลุมผลิตปิโตรเลียม', coo: 'MY', hsCode: '34031919', qty: 3, uom: 'DR', unitPrice: 1466.24, amount: 4398.72, netWt: 700, grossWt: 700, dutyRate: '3%', dimensions: '3 Drums (200L/Drum)', pkgType: 'PACKAGES' }
];

export const SAMPLE_ITEMS_16936: StagingCustomsItem[] = RAW_16936_ROWS.map((row) => {
  const classification = inferClassificationFromItem(row.description, row.hsCode, row.uom);
  const type = inferTypeFromDescription(row.description, classification);
  const itemNumber = row.partNo
    ? row.partNo
    : `SDX-${classification === 'ms_spare_part' ? 'MS' : 'AST'}-16936-${String(row.lineNo).padStart(3, '0')}`;

  return {
    id: `item-16936-${row.lineNo}`,
    lineNo: row.lineNo,
    itemNumber,
    partNumber: row.partNo || undefined,
    name: row.description,
    nameTh: row.nameTh || translateCustomsDescriptionToThai(row.description),
    type,
    classification,
    hsCode: row.hsCode,
    dimensions: row.dimensions,
    weight: `${row.netWt.toLocaleString()} kg`,
    weightKg: row.netWt,
    grossWeightKg: row.grossWt,
    quantity: row.qty,
    unit: row.uom,
    originCountry: row.coo,
    dutyRate: row.dutyRate,
    unitPriceUsd: row.unitPrice,
    priceUsd: row.amount,
    priceThb: parseFloat((row.amount * THB_PER_USD).toFixed(2)),
    serialNumber: row.serialNo || undefined,
    pkgType: row.pkgType,
    warehouseLocation: 'MM Logistics Free Zone (6613) - Ranong',
    areaRemark: `Line ${row.lineNo} • ${DECLARATION_16936.customsDeclarationNumber} Receiving Bay`,
    isCutOut: false,
    isVerified: true
  };
});

export const SAMPLE_DECLARATION_17009 = {
  customsDeclarationNumber: 'A010-0-6911-17009',
  refCode: 'DOOK100004235',
  importerName: 'SCHLUMBERGER OVERSEAS S.A.',
  taxId: '0100517000261 Branch: 0000',
  invoiceNumber: 'BL-POSCO-BW1-TS-20261109-02',
  invoiceDate: '08/11/2569 (2026)',
  vesselName: 'GREATSHIP MANISHA (เรือ) VOY: GMN017',
  importDate: '08/11/2569',
  portOfImport: '6601 ด่านศุลกากรระนอง (Ranong Customs)',
  portOfDischarge: '6614 ท่าเรือระนอง (Ranong Port)',
  customsReleasePlace: '6613 เขตปลอดอากร บริษัท เอ็ม เอ็ม ลอจิสติคส์ จำกัด ระนอง (MM Logistics Free Zone)',
  originCountry: 'MALAYSIA (MY)',
  exportTransitCountry: 'MYANMAR (MM)',
  totalPackages: '5 PACKAGES (FIVE PACKAGES ONLY)',
  totalNetWeightKg: 5930.0,
  totalGrossWeightKg: 15310.0,
  cifValueThb: 1135958.46,
  cifValueUsd: 33670.00,
  totalDutyThb: 87882.08,
  customsStatus: 'STATUS=03 (ชำระภาษีและผ่านพิธีการศุลกากรเรียบร้อยแล้ว)'
};

export const SAMPLE_ITEMS_17009: StagingCustomsItem[] = [
  {
    id: 'item-1',
    lineNo: 1,
    itemNumber: 'SDX-MS-2026-001',
    name: 'WELL TEST IRON PACKAGE',
    nameTh: 'ชุดท่อแรงดันสำหรับงานทดสอบหลุมผลิต (Well Test Iron Package)',
    type: 'Equipment',
    classification: 'ms_spare_part',
    hsCode: '73043990',
    dimensions: '120 x 80 x 100 cm',
    weight: '550 kg',
    weightKg: 550,
    quantity: 1,
    unit: 'SET',
    originCountry: 'MY',
    dutyRate: '5%',
    priceUsd: 500.0,
    priceThb: 16869.0,
    serialNumber: 'WT-IRON-001',
    areaRemark: 'Warehouse Yard A - Section 1 (Well Test Bay)',
    isCutOut: false,
    isVerified: true
  },
  {
    id: 'item-2',
    lineNo: 2,
    itemNumber: 'SDX-AST-2026-002',
    name: "10' HALF HEIGHT BASKET S/N CBN1A-001",
    nameTh: 'ตะกร้าขนส่งแบบครึ่งความสูง ขนาด 10 ฟุต หมายเลข CBN1A-001 (ไม่มีสินค้า)',
    type: 'Equipment',
    classification: 'asset',
    hsCode: '73269099',
    dimensions: '304 x 243 x 130 cm',
    weight: '2,690 kg',
    weightKg: 2690,
    quantity: 1,
    unit: 'EA',
    originCountry: 'CN',
    dutyRate: '10%',
    priceUsd: 12096.0,
    priceThb: 408094.85,
    serialNumber: 'CBN1A-001',
    areaRemark: 'Ranong Free Zone Bay 4 - Basket Staging',
    isCutOut: false,
    isVerified: true
  },
  {
    id: 'item-3',
    lineNo: 3,
    itemNumber: 'SDX-AST-2026-003',
    name: "10' HALF HEIGHT BASKET S/N CBN1A-002",
    nameTh: 'ตะกร้าขนส่งแบบครึ่งความสูง ขนาด 10 ฟุต หมายเลข CBN1A-002 (ไม่มีสินค้า)',
    type: 'Equipment',
    classification: 'asset',
    hsCode: '73269099',
    dimensions: '304 x 243 x 130 cm',
    weight: '2,690 kg',
    weightKg: 2690,
    quantity: 1,
    unit: 'EA',
    originCountry: 'CN',
    dutyRate: '10%',
    priceUsd: 12096.0,
    priceThb: 408094.85,
    serialNumber: 'CBN1A-002',
    areaRemark: 'Ranong Free Zone Bay 4 - Basket Staging',
    isCutOut: false,
    isVerified: true
  },
  {
    id: 'item-4',
    lineNo: 4,
    itemNumber: 'SDX-AST-2026-004',
    name: "10' HALF HEIGHT BASKET S/N OEGU1441881",
    nameTh: 'ตะกร้าขนส่งแบบครึ่งความสูง ขนาด 10 ฟุต หมายเลข OEGU1441881 (ไม่มีสินค้า)',
    type: 'Equipment',
    classification: 'asset',
    hsCode: '73269099',
    dimensions: '304 x 243 x 130 cm',
    weight: '1,380 kg',
    weightKg: 1380,
    quantity: 1,
    unit: 'EA',
    originCountry: 'CN',
    dutyRate: '10%',
    priceUsd: 6978.0,
    priceThb: 235423.76,
    serialNumber: 'OEGU1441881',
    areaRemark: 'Ranong Free Zone Bay 5 - Staging Area',
    isCutOut: false,
    isVerified: true
  },
  {
    id: 'item-5',
    lineNo: 5,
    itemNumber: 'SDX-AST-2026-005',
    name: 'OEG TDA LAB CABIN S/N OEGU209713 2',
    nameTh: 'ตู้ปฏิบัติการ OEG TDA หมายเลข OEGU209713 2',
    type: 'Machinery',
    classification: 'asset',
    hsCode: '94069030',
    dimensions: '605 x 243 x 259 cm (20ft ISO Cabin)',
    weight: '8,000 kg',
    weightKg: 8000,
    quantity: 1,
    unit: 'EA',
    originCountry: 'MY',
    dutyRate: '20%',
    priceUsd: 2000.0,
    priceThb: 67476.0,
    serialNumber: 'OEGU209713-2',
    areaRemark: 'Heavy Equipment Staging Zone - Ranong Yard 2',
    isCutOut: false,
    isVerified: true
  }
];

export const DECLARATION_17021 = {
  customsDeclarationNumber: 'A010-0-6911-17021',
  refCode: 'DOOK100004236',
  importerName: 'SCHLUMBERGER OVERSEAS S.A.',
  taxId: '0100517000261 Branch: 0000',
  invoiceNumber: 'BL-POSCO-BW1-MIES-20261107-03',
  invoiceDate: '07/11/2569 (2026)',
  vesselName: 'GREATSHIP MANISHA (เรือ) VOY: GMN017',
  importDate: '08/11/2569',
  portOfImport: '6601 ด่านศุลกากรระนอง (Ranong Customs)',
  portOfDischarge: '6614 ท่าเรือระนอง (Ranong Port)',
  customsReleasePlace: '6614 ท่าเรือระนอง (ศภ.1)',
  originCountry: 'CHINA (CN)',
  exportTransitCountry: 'MYANMAR (MM)',
  totalPackages: '1 CONTAINER, NOT OTHERWISE SPECIFIED AS TRANSPORT EQUIPMENT ONLY',
  totalNetWeightKg: 1700.0,
  totalGrossWeightKg: 1700.0,
  cifValueThb: 40485.60,
  cifValueUsd: 1200.00,
  totalDutyThb: 2833.99,
  customsStatus: 'STATUS=03 (ชำระภาษีและผ่านพิธีการศุลกากรเรียบร้อยแล้ว)',
  pdfAssetPath: '/assets/aistudio/A0100691117021_625352db.pdf'
};

export const SAMPLE_ITEMS_17021: StagingCustomsItem[] = [
  {
    id: 'item-17021-1',
    lineNo: 1,
    itemNumber: 'SDX-AST-2026-006',
    name: '6ft mini offshore container SN: M-M-6-1536',
    nameTh: 'ตู้คอนเทนเนอร์ทำด้วยเหล็ก',
    type: 'Equipment',
    classification: 'asset',
    hsCode: '86090090',
    dimensions: '198 x 175 x 260 cm (6ft Mini Offshore Container DNV 2.7-1)',
    weight: '1,700 kg',
    weightKg: 1700,
    quantity: 1,
    unit: 'EA',
    originCountry: 'CN',
    dutyRate: '0%',
    priceUsd: 1200.0,
    priceThb: 40485.60,
    serialNumber: 'M-M-6-1536',
    areaRemark: 'Ranong Port Yard 2 - Container Staging Bay 3',
    isCutOut: false,
    isVerified: true
  }
];

/**
 * Header-aware spreadsheet / CSV parser tailored for Thai Customs Clearance & Packing List CSVs
 * Handles format: Line Item, Part No., Serial No., Description, COO, HS Code, ECCN, QTY, UOM,
 * Unit Price, Amount, Net Wt. (kg), Gross Wt. (kg), Dimensions (cm), Pkg Qty, Pkg Type, CBM, Thai Meaning
 */
export function parseCustomsSpreadsheetRows(
  rows: any[][],
  fileName: string = '',
  defaultAreaRemark: string = 'Ranong Free Zone Yard'
): { declarationNo: string; items: StagingCustomsItem[] } {
  // Infer customs declaration number from filename if formatted like A0100691116936...
  let declarationNo = '';
  const decMatch = fileName.match(/A\d{3}-?\d-?\d{4}-?\d{5}/i);
  if (decMatch) {
    const digits = decMatch[0].replace(/[^A-Z0-9]/gi, '');
    if (digits.length === 13) {
      declarationNo = `${digits.slice(0, 4)}-${digits.slice(4, 5)}-${digits.slice(5, 9)}-${digits.slice(9, 14)}`;
    } else {
      declarationNo = decMatch[0];
    }
  }

  if (!rows || rows.length < 2) {
    return { declarationNo, items: [] };
  }

  // Locate header row within first 5 rows
  let headerIdx = 0;
  for (let r = 0; r < Math.min(5, rows.length); r++) {
    const rowStr = (rows[r] || []).map((c: any) => String(c || '').toLowerCase()).join(' ');
    if (
      rowStr.includes('description') ||
      rowStr.includes('hs code') ||
      rowStr.includes('line item') ||
      rowStr.includes('part no')
    ) {
      headerIdx = r;
      break;
    }
  }

  const headers = (rows[headerIdx] || []).map((h: any) => String(h || '').toLowerCase().trim());

  const findCol = (...keywords: string[]): number => {
    return headers.findIndex((h) => keywords.some((kw) => h.includes(kw)));
  };

  const colLine = findCol('line item', 'line no', 'item no', 'รายการ');
  const colPart = findCol('part no', 'part number', 'item number');
  const colSerial = findCol('serial', 's/n');
  const colDesc = findCol('description', 'desc', 'รายละเอียด');
  const colCoo = findCol('coo', 'origin', 'country');
  const colHs = findCol('hs code', 'hs', 'tariff', 'พิกัด');
  const colQty = findCol('qty', 'quantity');
  const colUom = findCol('uom', 'unit');
  const colUnitPrice = findCol('unit price');
  const colAmount = findCol('amount', 'cif', 'value', 'price');
  const colNetWt = findCol('net wt', 'weight', 'net weight');
  const colGrossWt = findCol('gross wt', 'gross weight');
  const colDim = findCol('dimension', 'size');
  const colPkgType = findCol('pkg type', 'package type');
  const colThai = findCol('thai meaning', 'thai', 'ภาษาไทย');

  const isStructuredSheet = colDesc >= 0 || colHs >= 0 || colLine >= 0;

  const parsed: StagingCustomsItem[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((cell: any) => cell === undefined || cell === null || String(cell).trim() === '')) {
      continue;
    }

    if (isStructuredSheet) {
      const desc = colDesc >= 0 ? String(row[colDesc] || '').trim() : String(row[0] || '').trim();
      if (!desc) continue;

      const lineNoVal = colLine >= 0 && row[colLine] ? Number(row[colLine]) || parsed.length + 1 : parsed.length + 1;
      const partNo = colPart >= 0 ? String(row[colPart] || '').trim() : '';
      const serialNo = colSerial >= 0 ? String(row[colSerial] || '').trim() : '';
      const coo = colCoo >= 0 && row[colCoo] ? String(row[colCoo]).trim() : 'MY';
      const hsCode = colHs >= 0 && row[colHs] ? String(row[colHs]).trim() : '73269099';
      const qty = colQty >= 0 && row[colQty] ? Number(row[colQty]) || 1 : 1;
      const uom = colUom >= 0 && row[colUom] ? String(row[colUom]).trim() : 'EA';
      const unitPrice = colUnitPrice >= 0 ? Number(row[colUnitPrice]) || 0 : 0;
      const amount = colAmount >= 0 && row[colAmount] !== undefined && row[colAmount] !== ''
        ? Number(row[colAmount]) || unitPrice * qty
        : unitPrice * qty;
      const netWt = colNetWt >= 0 && row[colNetWt] ? Number(row[colNetWt]) || 0 : 100;
      const grossWt = colGrossWt >= 0 && row[colGrossWt] ? Number(row[colGrossWt]) || netWt : netWt;
      const rawDim = colDim >= 0 ? String(row[colDim] || '').trim() : '';
      const pkgType = colPkgType >= 0 ? String(row[colPkgType] || '').trim() : 'PACKAGES';
      const rawThai = colThai >= 0 ? String(row[colThai] || '').trim() : '';

      // Avoid corrupted "?????" Thai strings from ANSI CSV exports
      const cleanThai = rawThai && !rawThai.includes('???')
        ? rawThai
        : translateCustomsDescriptionToThai(desc);

      const classification = inferClassificationFromItem(desc, hsCode, uom);
      const itemType = inferTypeFromDescription(desc, classification);
      const itemNumber = partNo || `SDX-${classification === 'ms_spare_part' ? 'MS' : 'AST'}-${declarationNo.slice(-5) || '2026'}-${String(lineNoVal).padStart(3, '0')}`;

      parsed.push({
        id: `item-csv-${lineNoVal}-${i}`,
        lineNo: lineNoVal,
        itemNumber,
        partNumber: partNo || undefined,
        name: desc,
        nameTh: cleanThai,
        type: itemType,
        classification,
        hsCode,
        dimensions: rawDim || `${desc.slice(0, 28)} Standard`,
        weight: `${netWt.toLocaleString()} kg`,
        weightKg: netWt,
        grossWeightKg: grossWt,
        quantity: qty,
        unit: uom,
        originCountry: coo,
        dutyRate: '0%',
        unitPriceUsd: unitPrice,
        priceUsd: amount,
        priceThb: parseFloat((amount * THB_PER_USD).toFixed(2)),
        serialNumber: serialNo || undefined,
        pkgType: pkgType || 'PACKAGES',
        areaRemark: defaultAreaRemark || 'Ranong Free Zone Yard',
        isCutOut: false,
        isVerified: true
      });
    } else {
      // Fallback positional columns
      if (!row[0]) continue;
      const desc = String(row[0] || `Customs Item ${i}`);
      const hs = String(row[1] || '73269099');
      const qty = Number(row[2]) || 1;
      const unit = String(row[3] || 'EA');
      const weightKg = Number(row[4]) || 100;
      const price = Number(row[5]) || 0;
      const serial = String(row[6] || '');
      const classification = inferClassificationFromItem(desc, hs, unit);

      parsed.push({
        id: `item-upload-${i}`,
        lineNo: parsed.length + 1,
        itemNumber: `SDX-${classification === 'ms_spare_part' ? 'MS' : 'AST'}-2026-${String(i).padStart(3, '0')}`,
        name: desc,
        nameTh: translateCustomsDescriptionToThai(desc),
        type: inferTypeFromDescription(desc, classification),
        classification,
        hsCode: hs,
        dimensions: '120 x 80 x 100 cm',
        weight: `${weightKg.toLocaleString()} kg`,
        weightKg,
        quantity: qty,
        unit,
        originCountry: 'MY',
        dutyRate: '10%',
        priceUsd: price,
        priceThb: parseFloat((price * THB_PER_USD).toFixed(2)),
        serialNumber: serial || undefined,
        areaRemark: defaultAreaRemark || 'Ranong Free Zone Yard',
        isCutOut: false,
        isVerified: true
      });
    }
  }

  return { declarationNo, items: parsed };
}
