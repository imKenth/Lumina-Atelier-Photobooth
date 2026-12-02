import { useCallback, useEffect, useState } from 'react';
import { Download, FileWarning, Images, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Button, Card, EmptyState, Modal, PageHeader } from '../../components/ui/UiComponents.jsx';
import { dbBridge } from '../../services/databaseBridge.js';

export default function GalleryPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterEvent, setFilterEvent] = useState('all');
  const [previewItem, setPreviewItem] = useState(null);
  const [deleteId, setDeleteId] = useState(null);

  const loadGallery = useCallback(async () => {
    setLoading(true);
    try {
      if (dbBridge.isAvailable()) {
        const rows = await dbBridge.listGallery();
        setItems(rows);
      }
    } catch (err) {
      toast.error('Failed to load photo gallery.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGallery();
  }, [loadGallery]);

  const eventOptions = ['all', ...new Set(items.map((i) => i.eventName).filter(Boolean))];

  const filtered = items.filter((item) => {
    const q = search.toLowerCase();
    const matchSearch =
      (item.sessionCode || '').toLowerCase().includes(q) ||
      (item.templateName || '').toLowerCase().includes(q) ||
      (item.customerName || '').toLowerCase().includes(q);
    const matchEvent = filterEvent === 'all' || item.eventName === filterEvent;
    return matchSearch && matchEvent;
  });

  const handleDownload = (dataUrl, filename) => {
    if (!dataUrl) {
      toast.error('Image file is missing from storage.');
      return;
    }
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(`Downloaded ${filename}`);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await dbBridge.deletePhoto(deleteId);
      setItems((prev) => prev.filter((i) => i.id !== deleteId));
      setDeleteId(null);
      toast.success('Photo removed from storage & database.');
    } catch (err) {
      toast.error(err.message || 'Could not delete photo.');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Photo Gallery"
        subtitle={`${items.length} stored photo(s) • Originals & Edited Compositions`}
        actions={
          <Button variant="outline" size="sm" onClick={loadGallery} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        }
      />

      <Card className="flex flex-wrap items-center gap-3 p-3.5">
        <div className="flex flex-1 items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by session code, template, or customer..."
            className="w-full bg-transparent text-sm text-[#0F172A] placeholder-slate-400 focus:outline-none"
          />
        </div>
        <select
          value={filterEvent}
          onChange={(e) => setFilterEvent(e.target.value)}
          className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#0F172A] focus:border-[#059669] focus:outline-none"
        >
          {eventOptions.map((ev) => (
            <option key={ev} value={ev}>
              {ev === 'all' ? 'All Events' : ev}
            </option>
          ))}
        </select>
      </Card>

      {loading ? (
        <Card className="p-8 text-center text-xs text-slate-500">Loading stored photos...</Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={Images}
            title="No photos in gallery"
            description="Captured photobooth photos and edited compositions will appear here automatically."
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => (
            <Card key={item.id} className="overflow-hidden">
              <div
                onClick={() => setPreviewItem(item)}
                className="group relative flex h-48 cursor-pointer items-center justify-center bg-slate-100 overflow-hidden"
              >
                {item.previewDataUrl ? (
                  <img
                    src={item.previewDataUrl}
                    alt={`${item.sessionCode} #${item.photoOrder + 1}`}
                    className="h-full w-full object-cover transition-transform group-hover:scale-105"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-slate-400 p-4 text-center">
                    <FileWarning className="h-8 w-8 text-amber-500 mb-1" />
                    <span className="text-xs font-semibold">Image file missing</span>
                    <span className="text-[10px]">{item.originalPath}</span>
                  </div>
                )}

                <div className="absolute top-2.5 left-2.5">
                  <Badge variant={item.editedExists ? 'gold' : 'emerald'}>
                    {item.editedExists ? 'Edited + Original' : 'Original'}
                  </Badge>
                </div>
              </div>

              <div className="flex items-center justify-between p-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[#064E3B]">
                    {item.sessionCode} • Shot #{item.photoOrder + 1}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {item.templateName} • {item.eventName}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleDownload(
                        item.editedDataUrl || item.originalDataUrl,
                        `${item.sessionCode}-shot-${item.photoOrder + 1}.png`
                      )
                    }
                    className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-emerald-50 hover:text-[#064E3B]"
                    title="Download"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteId(item.id)}
                    className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete photo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Preview Modal comparing Original vs Edited */}
      <Modal
        open={Boolean(previewItem)}
        onClose={() => setPreviewItem(null)}
        title={previewItem ? `${previewItem.sessionCode} • Shot #${previewItem.photoOrder + 1}` : ''}
        maxWidth="max-w-3xl"
      >
        {previewItem && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-bold text-slate-500 uppercase">Original Capture</p>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2 flex items-center justify-center min-h-[200px]">
                  {previewItem.originalDataUrl ? (
                    <img
                      src={previewItem.originalDataUrl}
                      alt="Original"
                      className="max-h-64 rounded-lg object-contain"
                    />
                  ) : (
                    <span className="text-xs text-amber-600">Original file missing</span>
                  )}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-xs font-bold text-slate-500 uppercase">Final Edited Composition</p>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2 flex items-center justify-center min-h-[200px]">
                  {previewItem.editedDataUrl ? (
                    <img
                      src={previewItem.editedDataUrl}
                      alt="Edited"
                      className="max-h-64 rounded-lg object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">No edited composition saved yet</span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  handleDownload(previewItem.originalDataUrl, `${previewItem.sessionCode}-original.jpg`)
                }
                disabled={!previewItem.originalDataUrl}
              >
                <Download className="h-4 w-4" /> Download Original
              </Button>
              {previewItem.editedDataUrl && (
                <Button
                  size="sm"
                  onClick={() =>
                    handleDownload(previewItem.editedDataUrl, `${previewItem.sessionCode}-edited.png`)
                  }
                >
                  <Download className="h-4 w-4" /> Download Composition
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setPreviewItem(null)}>
                <X className="h-4 w-4" /> Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(deleteId)}
        onClose={() => setDeleteId(null)}
        title="Delete Photo"
        maxWidth="max-w-sm"
      >
        <p className="text-sm text-slate-600">
          Remove this photo from permanent storage and SQLite?
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDeleteId(null)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleDelete}>
            Delete
          </Button>
        </div>
      </Modal>
    </div>
  );
}
