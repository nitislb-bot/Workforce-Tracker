import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { HarcStepItem } from '../components/HarcChecklistExamModal';

export interface HarcWordExportPayload {
  workOrderTitle?: string;
  workOrderWorker?: string;
  workOrderPriority?: string;
  workOrderEndDate?: string;
  summary?: string;
  auditScore: number;
  steps: HarcStepItem[];
  requiredEquipmentDevices: string[];
  checkedEquipment: string[];
  checklist: string[];
}

function textToParagraphs(
  text: string | undefined,
  options?: { color?: string; bold?: boolean; size?: number; spacingAfter?: number }
): Paragraph[] {
  const clean = (text || '').trim();
  if (!clean) {
    return [
      new Paragraph({
        spacing: { after: options?.spacingAfter ?? 60 },
        children: [
          new TextRun({
            text: '-',
            color: '94A3B8',
            size: options?.size ?? 19,
          }),
        ],
      }),
    ];
  }

  return clean.split(/\r?\n/).map(
    (line, idx, arr) =>
      new Paragraph({
        spacing: { after: idx === arr.length - 1 ? (options?.spacingAfter ?? 60) : 40 },
        children: [
          new TextRun({
            text: line,
            color: options?.color ?? '1E293B',
            bold: options?.bold ?? false,
            size: options?.size ?? 19,
          }),
        ],
      })
  );
}

const CELL_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
};

function makeCell(
  label: string,
  valueParagraphs: Paragraph[],
  options?: { fill?: string; labelColor?: string; widthPct?: number }
): TableCell {
  return new TableCell({
    width: options?.widthPct ? { size: options.widthPct, type: WidthType.PERCENTAGE } : undefined,
    borders: CELL_BORDERS,
    shading: options?.fill ? { type: ShadingType.CLEAR, fill: options.fill } : undefined,
    margins: { top: 100, bottom: 100, left: 130, right: 130 },
    children: [
      new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({
            text: label.toUpperCase(),
            bold: true,
            size: 16,
            color: options?.labelColor ?? '475569',
          }),
        ],
      }),
      ...valueParagraphs,
    ],
  });
}

export async function exportHarcWorkOrderToWord(payload: HarcWordExportPayload): Promise<string> {
  const {
    workOrderTitle,
    workOrderWorker,
    workOrderPriority,
    workOrderEndDate,
    summary,
    auditScore,
    steps,
    requiredEquipmentDevices,
    checkedEquipment,
    checklist,
  } = payload;

  const generatedAt = new Date().toLocaleString();
  const safeTitle = (workOrderTitle || 'HARC_Work_Order_Steps')
    .trim()
    .replace(/[^a-zA-Z0-9\u0E00-\u0E7F_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'HARC_Work_Order_Steps';

  const children: Array<Paragraph | Table> = [];

  // Title Banner
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      alignment: AlignmentType.LEFT,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: 'HARC SAFETY & ACTIVITY PROCESS WORK ORDER',
          bold: true,
          size: 32,
          color: '0F172A',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: `Step-by-Step Activity Procedures, Hazard Controls, PPE & Worker Follow-Up Guide  |  Generated: ${generatedAt}`,
          size: 18,
          color: '475569',
        }),
      ],
    })
  );

  // Work Order Metadata Table
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            makeCell('Work Order Title', textToParagraphs(workOrderTitle || 'Project Work Order', { bold: true }), {
              fill: 'F8FAFC',
              widthPct: 50,
            }),
            makeCell('Assigned Worker / Team', textToParagraphs(workOrderWorker || 'Not yet assigned'), {
              fill: 'F8FAFC',
              widthPct: 50,
            }),
          ],
        }),
        new TableRow({
          children: [
            makeCell(
              'Schedule & Priority',
              textToParagraphs(`Priority: ${workOrderPriority || 'Standard'}   |   Target End Date: ${workOrderEndDate || 'N/A'}`),
              { fill: 'FFFFFF', widthPct: 50 }
            ),
            makeCell(
              'HARC Audit Readiness',
              textToParagraphs(`Total Steps: ${steps.length}   |   Audit Score: ${auditScore}%   |   Verified Devices: ${checkedEquipment.length}`),
              { fill: 'FFFFFF', widthPct: 50 }
            ),
          ],
        }),
      ],
    }),
    new Paragraph({ spacing: { after: 200 }, children: [] })
  );

  // Executive / Preliminary Summary
  if (summary && summary.trim()) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: '1. HARC Scope & Risk Control Summary',
            bold: true,
            size: 24,
            color: '1E3A8A',
          }),
        ],
      }),
      ...textToParagraphs(summary, { spacingAfter: 180 })
    );
  }

  // Sequential Steps Section
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: `2. Sequential Activity Process Steps & Worker Follow-Up (${steps.length} Steps)`,
          bold: true,
          size: 24,
          color: '1E3A8A',
        }),
      ],
    })
  );

  steps.forEach((step, idx) => {
    const stepNumber = idx + 1;
    const stepHeading = step.name?.trim() || `Step ${stepNumber}`;

    children.push(
      new Paragraph({
        spacing: { before: 140, after: 80 },
        children: [
          new TextRun({
            text: `Step ${stepNumber}: ${stepHeading}`,
            bold: true,
            size: 22,
            color: '312E81',
          }),
        ],
      })
    );

    const stepRows: TableRow[] = [
      new TableRow({
        children: [
          makeCell(
            'Exact HARC Activity Process / Procedure',
            [
              ...(step.activity && step.activity !== step.name
                ? [
                    new Paragraph({
                      spacing: { after: 60 },
                      children: [
                        new TextRun({
                          text: `Activity Process: ${step.activity}`,
                          bold: true,
                          size: 19,
                          color: '3730A3',
                        }),
                      ],
                    }),
                  ]
                : []),
              ...textToParagraphs(step.description),
            ],
            { fill: 'F8FAFC', labelColor: '312E81', widthPct: 100 }
          ),
        ],
      }),
    ];

    if (step.workerSummary && step.workerSummary.trim()) {
      stepRows.push(
        new TableRow({
          children: [
            makeCell(
              'AI Step-by-Step Guide (Easy Worker Follow-Up)',
              textToParagraphs(step.workerSummary, { color: '1E1B4B', bold: false }),
              { fill: 'EEF2FF', labelColor: '4338CA', widthPct: 100 }
            ),
          ],
        })
      );
    }

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          ...stepRows,
          new TableRow({
            children: [
              makeCell('Operational Hazard', textToParagraphs(step.hazard, { color: '7F1D1D' }), {
                fill: 'FEF2F2',
                labelColor: 'B91C1C',
                widthPct: 50,
              }),
              makeCell('Hazardous Consequence', textToParagraphs(step.consequence, { color: '881337' }), {
                fill: 'FFF1F2',
                labelColor: 'BE123C',
                widthPct: 50,
              }),
            ],
          }),
          new TableRow({
            children: [
              makeCell('Proactive Prevention Controls', textToParagraphs(step.prevention, { color: '064E3B' }), {
                fill: 'ECFDF5',
                labelColor: '047857',
                widthPct: 50,
              }),
              makeCell(
                'Mitigation & Emergency Controls',
                textToParagraphs(step.mitigation, { color: '1E3A8A' }),
                { fill: 'EFF6FF', labelColor: '1D4ED8', widthPct: 50 }
              ),
            ],
          }),
          new TableRow({
            children: [
              makeCell(
                'Required PPE & Equipment for Step',
                textToParagraphs(step.requiredEquipment, { color: '78350F' }),
                { fill: 'FFFBEB', labelColor: 'B45309', widthPct: 50 }
              ),
              makeCell(
                'Safety Verification Checkpoint',
                textToParagraphs(step.safetyVerification, { color: '1E293B' }),
                { fill: 'F8FAFC', labelColor: '334155', widthPct: 50 }
              ),
            ],
          }),
        ],
      }),
      new Paragraph({ spacing: { after: 120 }, children: [] })
    );
  });

  // Required Equipment & PPE Section
  const allEquip = Array.from(new Set([...checkedEquipment, ...requiredEquipmentDevices])).filter(Boolean);
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 180, after: 80 },
      children: [
        new TextRun({
          text: `3. Required PPE & Safety Devices (${checkedEquipment.length} Selected / ${allEquip.length} Listed)`,
          bold: true,
          size: 24,
          color: '1E3A8A',
        }),
      ],
    })
  );

  if (allEquip.length === 0) {
    children.push(...textToParagraphs('No mandatory PPE or safety devices specified.', { spacingAfter: 120 }));
  } else {
    allEquip.forEach((item) => {
      const isSelected = checkedEquipment.includes(item);
      children.push(
        new Paragraph({
          spacing: { after: 50 },
          children: [
            new TextRun({
              text: `${isSelected ? '[✓ MANDATORY] ' : '[ ] '} ${item}`,
              bold: isSelected,
              size: 19,
              color: isSelected ? '065F46' : '475569',
            }),
          ],
        })
      );
    });
  }

  // Verification Checklist Section
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 180, after: 80 },
      children: [
        new TextRun({
          text: `4. Pre-Job Safety Verification Checklist (${checklist.length} Checkpoints)`,
          bold: true,
          size: 24,
          color: '1E3A8A',
        }),
      ],
    })
  );

  if (checklist.length === 0) {
    children.push(...textToParagraphs('No checklist checkpoints added.', { spacingAfter: 120 }));
  } else {
    checklist.forEach((chk, i) => {
      children.push(
        new Paragraph({
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: `[  ]  ${i + 1}. ${chk}`,
              size: 19,
              color: '1E293B',
            }),
          ],
        })
      );
    });
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const fileName = `${safeTitle}_${new Date().toISOString().slice(0, 10)}.docx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return fileName;
}
