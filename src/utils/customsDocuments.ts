import { db } from '../firebase';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  query,
  where,
  orderBy
} from 'firebase/firestore';
import { CustomsDocumentRecord } from '../types/inventory';

const INLINE_MAX_CHARS = 650000;
const CHUNK_SIZE_CHARS = 480000;

export function normalizeDeclarationKey(declarationNo?: string): string {
  return (declarationNo || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function getPresetCustomsPdfInfo(declarationNo?: string): { url: string; fileName: string } | null {
  const norm = normalizeDeclarationKey(declarationNo);
  if (!norm) return null;
  if (norm.includes('16936')) {
    return {
      url: '/assets/aistudio/A0100691116936_27a33287.pdf',
      fileName: 'A010-0-6911-16936_Customs_Clearance.pdf'
    };
  }
  if (norm.includes('17021')) {
    return {
      url: '/assets/aistudio/A0100691117021_625352db.pdf',
      fileName: 'A010-0-6911-17021_Customs_Clearance.pdf'
    };
  }
  if (norm.includes('17009')) {
    return {
      url: '/assets/aistudio/A0100691117009_04cacd02.pdf',
      fileName: 'A010-0-6911-17009_Customs_Clearance.pdf'
    };
  }
  return null;
}

function base64ToBlob(rawBase64: string, mimeType = 'application/pdf'): Blob {
  const clean = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
  const byteCharacters = atob(clean);
  const byteArrays: Uint8Array<ArrayBuffer>[] = [];
  for (let offset = 0; offset < byteCharacters.length; offset += 8192) {
    const slice = byteCharacters.slice(offset, offset + 8192);
    const byteNumbers = new Array(slice.length);
    for (let i = 0; i < slice.length; i++) {
      byteNumbers[i] = slice.charCodeAt(i);
    }
    byteArrays.push(new Uint8Array(byteNumbers));
  }
  return new Blob(byteArrays, { type: mimeType });
}

export async function persistCustomsPdfDocument(params: {
  declarationNo: string;
  refCode?: string;
  fileName: string;
  mimeType?: string;
  base64Data?: string;
  staticUrl?: string;
  invoiceNumber?: string;
  importerName?: string;
  vesselName?: string;
  portOfImport?: string;
  customsReleasePlace?: string;
  receivingManifestNo?: string;
  uploadedBy: string;
  uploadedByName: string;
}): Promise<{ docId: string; fileName: string; staticUrl?: string }> {
  const normKey = normalizeDeclarationKey(params.declarationNo) || `DOC-${Date.now()}`;
  const docId = `customs_${normKey}`;
  const mimeType = params.mimeType || 'application/pdf';
  const now = new Date().toISOString();

  const rawBase64 = params.base64Data
    ? params.base64Data.includes(',')
      ? params.base64Data.split(',')[1]
      : params.base64Data
    : '';
  const estimatedBytes = rawBase64 ? Math.floor((rawBase64.length * 3) / 4) : 0;

  const baseRecord: Record<string, any> = {
    declarationNo: params.declarationNo.trim(),
    fileName: params.fileName,
    mimeType,
    fileSizeBytes: estimatedBytes,
    chunkCount: 0,
    uploadedBy: params.uploadedBy || 'supervisor',
    uploadedByName: params.uploadedByName || 'Supervisor',
    createdAt: now,
    updatedAt: now
  };

  if (params.refCode) baseRecord.refCode = params.refCode;
  if (params.invoiceNumber) baseRecord.invoiceNumber = params.invoiceNumber;
  if (params.importerName) baseRecord.importerName = params.importerName;
  if (params.vesselName) baseRecord.vesselName = params.vesselName;
  if (params.portOfImport) baseRecord.portOfImport = params.portOfImport;
  if (params.customsReleasePlace) baseRecord.customsReleasePlace = params.customsReleasePlace;
  if (params.receivingManifestNo) baseRecord.receivingManifestNo = params.receivingManifestNo;
  if (params.staticUrl) baseRecord.staticUrl = params.staticUrl;

  if (rawBase64) {
    if (rawBase64.length <= INLINE_MAX_CHARS) {
      baseRecord.chunkCount = 0;
      baseRecord.base64Data = rawBase64;
      await setDoc(doc(db, 'customs_documents', docId), baseRecord, { merge: true });
    } else {
      const chunks: string[] = [];
      for (let i = 0; i < rawBase64.length; i += CHUNK_SIZE_CHARS) {
        chunks.push(rawBase64.slice(i, i + CHUNK_SIZE_CHARS));
      }
      baseRecord.chunkCount = chunks.length;
      await setDoc(doc(db, 'customs_documents', docId), baseRecord, { merge: true });
      await Promise.all(
        chunks.map((data, index) =>
          setDoc(doc(db, 'customs_documents', docId, 'chunks', String(index).padStart(4, '0')), {
            index,
            data
          })
        )
      );
    }
  } else {
    await setDoc(doc(db, 'customs_documents', docId), baseRecord, { merge: true });
  }

  return {
    docId,
    fileName: params.fileName,
    staticUrl: params.staticUrl
  };
}

export async function resolveCustomsPdfUrl(options: {
  docId?: string;
  staticUrl?: string;
  declarationNo?: string;
  fileName?: string;
}): Promise<{ url: string; fileName: string; isObjectUrl: boolean } | null> {
  // 1. Check persisted Firestore customs_documents first (by explicit docId or canonical declaration key)
  const candidateDocIds = new Set<string>();
  if (options.docId) candidateDocIds.add(options.docId);
  const norm = normalizeDeclarationKey(options.declarationNo);
  if (norm) candidateDocIds.add(`customs_${norm}`);

  for (const id of candidateDocIds) {
    try {
      const snap = await getDoc(doc(db, 'customs_documents', id));
      if (snap.exists()) {
        const data = snap.data() as CustomsDocumentRecord;
        if (data.base64Data) {
          const blob = base64ToBlob(data.base64Data, data.mimeType || 'application/pdf');
          return {
            url: URL.createObjectURL(blob),
            fileName: data.fileName || options.fileName || `${options.declarationNo || id}.pdf`,
            isObjectUrl: true
          };
        }
        if (data.chunkCount && data.chunkCount > 0) {
          const chunksSnap = await getDocs(
            query(collection(db, 'customs_documents', id, 'chunks'), orderBy('index', 'asc'))
          );
          const fullBase64 = chunksSnap.docs.map((d) => String(d.data().data || '')).join('');
          if (fullBase64) {
            const blob = base64ToBlob(fullBase64, data.mimeType || 'application/pdf');
            return {
              url: URL.createObjectURL(blob),
              fileName: data.fileName || options.fileName || `${options.declarationNo || id}.pdf`,
              isObjectUrl: true
            };
          }
        }
        if (data.staticUrl) {
          return {
            url: data.staticUrl,
            fileName: data.fileName || options.fileName || `${options.declarationNo || id}.pdf`,
            isObjectUrl: false
          };
        }
      }
    } catch (err) {
      console.warn('Could not load persisted customs_documents record:', err);
    }
  }

  // 2. Fallback: explicit static/non-blob URL on asset
  if (options.staticUrl && !options.staticUrl.startsWith('blob:')) {
    return {
      url: options.staticUrl,
      fileName: options.fileName || `${options.declarationNo || 'Customs_Clearance'}.pdf`,
      isObjectUrl: false
    };
  }

  // 3. Fallback: match by declaration number from bundled presets
  const preset = getPresetCustomsPdfInfo(options.declarationNo);
  if (preset) {
    return {
      url: preset.url,
      fileName: options.fileName || preset.fileName,
      isObjectUrl: false
    };
  }

  // 4. Fallback: query customs_documents by exact declarationNo field
  if (options.declarationNo) {
    try {
      const matches = await getDocs(
        query(collection(db, 'customs_documents'), where('declarationNo', '==', options.declarationNo.trim()))
      );
      if (!matches.empty) {
        const first = matches.docs[0];
        if (first.id && !candidateDocIds.has(first.id)) {
          return resolveCustomsPdfUrl({ ...options, docId: first.id });
        }
      }
    } catch {
      // Ignore query errors
    }
  }

  return null;
}

export async function downloadCustomsPdfEvidence(options: {
  docId?: string;
  staticUrl?: string;
  declarationNo?: string;
  fileName?: string;
}): Promise<boolean> {
  const resolved = await resolveCustomsPdfUrl(options);
  if (!resolved) return false;

  const anchor = document.createElement('a');
  anchor.href = resolved.url;
  anchor.download = resolved.fileName.toLowerCase().endsWith('.pdf')
    ? resolved.fileName
    : `${resolved.fileName}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  if (resolved.isObjectUrl) {
    setTimeout(() => URL.revokeObjectURL(resolved.url), 10000);
  }
  return true;
}

export async function listCustomsPdfDocuments(): Promise<Array<CustomsDocumentRecord & { id: string }>> {
  try {
    const snap = await getDocs(collection(db, 'customs_documents'));
    const list: Array<CustomsDocumentRecord & { id: string }> = snap.docs.map((d) => {
      const data = d.data() as CustomsDocumentRecord;
      return {
        ...data,
        id: d.id,
        // Avoid holding giant inline base64 strings in state memory when listing history
        base64Data: undefined
      };
    });
    return list.sort((a, b) => {
      const ta = String(a.updatedAt || a.createdAt || '');
      const tb = String(b.updatedAt || b.createdAt || '');
      return tb.localeCompare(ta);
    });
  } catch (err) {
    console.warn('Could not list customs_documents history:', err);
    return [];
  }
}
