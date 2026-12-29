import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/Toast';
import { BatchFileDrop } from '../features/collections/BatchFileDrop';
import { fa } from '../i18n/fa';

const COLLECTION_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

function makeFile(name: string, sizeBytes: number, type = 'application/pdf'): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: sizeBytes });
  return file;
}

describe('BatchFileDrop', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('validates extension, empty size, and 50 MB cap per file while uploading valid PDFs via drag-and-drop', async () => {
    const uploadedNames: string[] = [];
    const onFileUploaded = vi.fn();

    class MockXHR {
      upload = { onprogress: null as ((ev: ProgressEvent) => void) | null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      status = 202;
      responseText = '';
      open = vi.fn();
      setRequestHeader = vi.fn();
      getResponseHeader = vi.fn(() => null);
      abort = vi.fn();
      send = vi.fn((body: FormData) => {
        const file = body.get('file') as File;
        uploadedNames.push(file.name);
        this.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 } as ProgressEvent);
        this.responseText = JSON.stringify({
          id: `doc-${uploadedNames.length}`,
          collectionId: COLLECTION_ID,
          fileName: file.name,
          sizeBytes: file.size,
          status: 'Uploaded',
          pageCount: null,
          createdAt: '2026-10-02T10:00:00Z',
        });
        setTimeout(() => this.onload?.(), 5);
      });
    }
    vi.stubGlobal('XMLHttpRequest', MockXHR);

    render(
      <ToastProvider>
        <BatchFileDrop collectionId={COLLECTION_ID} onFileUploaded={onFileUploaded} />
      </ToastProvider>,
    );

    const region = screen.getByRole('region', { name: fa.collectionDetail.uploadSectionTitle });
    const dropZone = region.querySelector('[data-dragging]') as HTMLDivElement;

    const wrongExt = makeFile('notes.txt', 100, 'text/plain');
    const emptyPdf = makeFile('empty.pdf', 0);
    const hugePdf = makeFile('huge.pdf', 51 * 1024 * 1024);
    const validPdf = makeFile('valid.pdf', 2048);

    fireEvent.dragOver(dropZone);
    expect(dropZone).toHaveAttribute('data-dragging', 'true');

    fireEvent.drop(dropZone, {
      dataTransfer: { files: [wrongExt, emptyPdf, hugePdf, validPdf] },
    });
    expect(dropZone).toHaveAttribute('data-dragging', 'false');

    expect(await screen.findByText(fa.collectionDetail.invalidFileType)).toBeInTheDocument();
    expect(screen.getByText(fa.collectionDetail.emptyFileError)).toBeInTheDocument();
    expect(screen.getByText(fa.collectionDetail.fileTooLargeClient(50))).toBeInTheDocument();

    await waitFor(() => {
      expect(onFileUploaded).toHaveBeenCalledTimes(1);
    });
    expect(uploadedNames).toEqual(['valid.pdf']);
    expect(screen.getByText(fa.collectionDetail.uploadQueue.success)).toBeInTheDocument();
  });
});
