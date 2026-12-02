import {
  Check,
  Edit2,
  Eye,
  GalleryHorizontal,
  Layers,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Card,
  Modal,
  PageHeader,
} from '../../components/ui/UiComponents.jsx';
import { dbBridge } from '../../services/databaseBridge.js';
import { useConfirmDialog } from '../../hooks/useConfirmDialog.js';
import {
  generateSlotsForTemplate,
  normalizeTemplate,
  validateTemplateDefinition,
} from '../../services/templateLayout.js';
import { getStoredTemplates, saveStoredTemplates } from '../../data/templatesData.js';

export default function TemplatesPage() {
  const { confirm, dialog } = useConfirmDialog();
  const [templates, setTemplates] = useState(() => getStoredTemplates());

  useEffect(() => {
    if (dbBridge.isAvailable()) {
      dbBridge
        .listTemplates()
        .then((rows) => {
          if (Array.isArray(rows) && rows.length > 0) {
            updateTemplatesList(rows);
          }
        })
        .catch(() => {});
    }
  }, []);

  const updateTemplatesList = (next) => {
    const normalized = (Array.isArray(next) ? next : [])
      .map(normalizeTemplate)
      .filter(Boolean);
    setTemplates(normalized);
    saveStoredTemplates(normalized);
  };

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [previewTemplate, setPreviewTemplate] = useState(null);

  // Form State for creating / editing templates
  const [form, setForm] = useState({
    name: '',
    layoutType: '2x2',
    shots: 4,
    orientation: 'Portrait',
    aspectRatio: '2:3',
    width: 1200,
    height: 1800,
    accent: '#064E3B',
    description: '',
    active: true,
  });

  const handleToggleActive = async (tpl) => {
    if (tpl.active) {
      const confirmed = await confirm({
        title: 'Deactivate this template?',
        message: `"${tpl.name}" will no longer be selectable in the photobooth.`,
        details: 'Existing sessions and print history are preserved.',
        confirmLabel: 'Deactivate',
        cancelLabel: 'Cancel',
        tone: 'warning',
      });
      if (!confirmed) return;
    }

    const id = tpl.id;
    try {
      if (dbBridge.isAvailable()) {
        const updatedRow = await dbBridge.toggleTemplate(id);
        const updated = templates.map((t) => (t.id === id ? updatedRow : t));
        updateTemplatesList(updated);
        toast.success(`"${updatedRow?.name}" ${updatedRow?.active ? 'activated' : 'deactivated'}.`);
        return;
      }
      const updated = templates.map((t) =>
        t.id === id ? { ...t, active: !t.active } : t
      );
      updateTemplatesList(updated);
      const target = updated.find((t) => t.id === id);
      toast.success(`"${target?.name}" ${target?.active ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      toast.error(err.message || 'Could not update template status.');
    }
  };

  const handleOpenCreate = () => {
    setEditingTemplate(null);
    setForm({
      name: '',
      layoutType: '2x2',
      shots: 4,
      orientation: 'Portrait',
      aspectRatio: '2:3',
      width: 1200,
      height: 1800,
      accent: '#064E3B',
      description: '',
      active: true,
    });
    setCreateModalOpen(true);
  };

  const handleOpenEdit = (tpl) => {
    setEditingTemplate(tpl);
    setForm({
      name: tpl.name,
      layoutType: tpl.layoutType,
      shots: tpl.shots,
      orientation: tpl.orientation,
      aspectRatio: tpl.aspectRatio,
      width: tpl.width,
      height: tpl.height,
      accent: tpl.accent,
      description: tpl.description,
      active: tpl.active,
    });
    setCreateModalOpen(true);
  };

  const handleSaveTemplate = async () => {
    if (!form.name.trim()) {
      toast.error('Please enter a template name.');
      return;
    }
    if (!(Number(form.width) > 0) || !(Number(form.height) > 0)) {
      toast.error('Template width and height must be positive numbers.');
      return;
    }

    // Regenerate slots for BOTH create and edit. Changing shots/layout/dimensions
    // must never leave an old slot count or overlapping rectangles behind.
    const slots = generateSlotsForTemplate(form);
    const candidate = {
      ...(editingTemplate || {}),
      ...form,
      shots: Number(form.shots),
      slots,
      footerArea: { x: 0.08, y: 0.89, width: 0.84, height: 0.08 },
      dimensionsLabel: `${form.width} × ${form.height} px`,
    };
    const validation = validateTemplateDefinition(candidate);
    if (!validation.valid) {
      toast.error(validation.errors[0] || 'Invalid template configuration.');
      return;
    }

    const payload = normalizeTemplate({
      ...candidate,
      id: editingTemplate?.id || `tpl-${Date.now()}`,
      templateKey: editingTemplate?.templateKey || editingTemplate?.id || `tpl-${Date.now()}`,
      slots,
    });

    try {
      if (dbBridge.isAvailable()) {
        const saved = await dbBridge.saveTemplate(payload);
        if (editingTemplate) {
          updateTemplatesList(templates.map((t) => (t.id === editingTemplate.id ? saved : t)));
          toast.success(`Updated template "${saved.name}" in SQLite`);
        } else {
          updateTemplatesList([saved, ...templates]);
          toast.success(`Created template "${saved.name}" in SQLite`);
        }
      } else if (editingTemplate) {
        updateTemplatesList(templates.map((t) => (t.id === editingTemplate.id ? payload : t)));
        toast.success(`Updated template "${form.name}"`);
      } else {
        updateTemplatesList([payload, ...templates]);
        toast.success(`Created new template "${form.name}"`);
      }
      setCreateModalOpen(false);
    } catch (err) {
      toast.error(err.message || 'Could not save template.');
    }
  };

  const handleDelete = async () => {
    const target = templates.find((t) => t.id === deleteId);
    try {
      if (dbBridge.isAvailable()) {
        const res = await dbBridge.deleteTemplate(deleteId);
        if (res?.deactivated) {
          toast.info(`"${target?.name}" has existing sessions and was deactivated.`);
          const fresh = await dbBridge.listTemplates();
          updateTemplatesList(fresh);
          setDeleteId(null);
          return;
        }
      }
      const updated = templates.filter((t) => t.id !== deleteId);
      updateTemplatesList(updated);
      toast.success(`Deleted template "${target?.name}"`);
      setDeleteId(null);
    } catch (err) {
      toast.error(err.message || 'Could not delete template.');
    }
  };

  const inputCls =
    'w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-[#0F172A] focus:border-[#059669] focus:outline-none';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Template Management"
        subtitle={`${templates.filter((t) => t.active).length} active formats • ${templates.length} total in catalog`}
        actions={
          <Button size="sm" onClick={handleOpenCreate}>
            <Plus className="h-4 w-4" /> Add Template
          </Button>
        }
      />

      {/* Grid of Templates */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {templates.map((tpl) => (
          <Card key={tpl.id} className="p-5 transition hover:border-[#C9A227]/40 flex flex-col justify-between">
            <div>
              {/* Header Visual Box */}
              <div
                className="mb-4 flex h-28 items-center justify-center rounded-2xl relative overflow-hidden"
                style={{
                  background: `linear-gradient(135deg, ${tpl.accent}15, ${tpl.accent}35)`,
                  borderColor: tpl.accent,
                  borderWidth: 1.5,
                }}
              >
                <Layers className="h-8 w-8" style={{ color: tpl.accent }} />
                <span className="absolute bottom-2 right-2 rounded-md bg-black/40 px-2 py-0.5 font-mono text-[9px] text-white">
                  {tpl.width}×{tpl.height}
                </span>
              </div>

              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-[#064E3B] text-sm">{tpl.name}</p>
                  <p className="mt-0.5 text-xs text-slate-500 line-clamp-2">{tpl.description}</p>
                </div>
                <Badge variant={tpl.active ? 'emerald' : 'slate'}>
                  {tpl.active ? 'Active' : 'Inactive'}
                </Badge>
              </div>

              <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 px-3 py-2 text-center text-xs">
                <div>
                  <p className="font-bold text-[#0F172A]">{tpl.shots}</p>
                  <p className="text-slate-400 text-[10px]">Shots</p>
                </div>
                <div>
                  <p className="font-bold text-[#0F172A]">{tpl.orientation}</p>
                  <p className="text-slate-400 text-[10px]">Orient.</p>
                </div>
                <div>
                  <p className="font-bold text-[#0F172A]">{tpl.aspectRatio || '2:3'}</p>
                  <p className="text-slate-400 text-[10px]">Aspect</p>
                </div>
              </div>
            </div>

            {/* Actions Bar */}
            <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => handleToggleActive(tpl)}
                className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                  tpl.active
                    ? 'bg-emerald-50 text-[#064E3B] hover:bg-emerald-100'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <Check className="h-3.5 w-3.5" />
                {tpl.active ? 'Active' : 'Inactive'}
              </button>

              <button
                type="button"
                onClick={() => setPreviewTemplate(tpl)}
                title="Preview Template Coordinates"
                className="cursor-pointer rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:bg-slate-50 hover:text-[#064E3B]"
              >
                <Eye className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => handleOpenEdit(tpl)}
                title="Edit Template Properties"
                className="cursor-pointer rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:bg-slate-50 hover:text-[#064E3B]"
              >
                <Edit2 className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setDeleteId(tpl.id)}
                title="Delete Template"
                className="cursor-pointer rounded-xl border border-slate-200 p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </Card>
        ))}

        {/* Upload Card */}
        <button
          type="button"
          onClick={handleOpenCreate}
          className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-slate-200 py-12 text-slate-400 transition hover:border-[#C9A227] hover:bg-[#FEF9E7]/40 hover:text-[#C9A227]"
        >
          <GalleryHorizontal className="h-8 w-8" />
          <span className="text-sm font-bold">Add Custom Template</span>
          <span className="text-xs text-slate-400">Configure dimensions &amp; positions</span>
        </button>
      </div>

      {/* CREATE / EDIT MODAL */}
      <Modal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title={editingTemplate ? 'Edit Template Definition' : 'Create New Template'}
        subtitle="Configure template canvas dimensions, aspect ratio, and photo slots."
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <Button size="sm" onClick={handleSaveTemplate}>
              Save Template
            </Button>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Template Name</label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. 2×2 Gala Keepsake"
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Layout Format</label>
              <select
                value={form.layoutType}
                onChange={(e) => {
                  const val = e.target.value;
                  let shots = 4;
                  let orient = 'Portrait';
                  let w = 1200;
                  let h = 1800;
                  let ratio = '2:3';

                  if (val.includes('strip-3-horizontal')) {
                    shots = 3;
                    orient = 'Landscape';
                    w = 1800;
                    h = 600;
                    ratio = '3:1';
                  } else if (val.includes('strip-3')) {
                    shots = 3;
                    orient = 'Portrait';
                    w = 600;
                    h = 1800;
                    ratio = '1:3';
                  } else if (val.includes('strip-4')) {
                    shots = 4;
                    orient = 'Portrait';
                    w = 600;
                    h = 1800;
                    ratio = '1:3';
                  } else if (val.includes('single')) {
                    shots = 1;
                    orient = 'Portrait';
                    w = 1200;
                    h = 1800;
                    ratio = '2:3';
                  } else if (val.includes('landscape')) {
                    shots = 4;
                    orient = 'Landscape';
                    w = 1800;
                    h = 1200;
                    ratio = '3:2';
                  }

                  setForm((p) => ({
                    ...p,
                    layoutType: val,
                    shots,
                    orientation: orient,
                    width: w,
                    height: h,
                    aspectRatio: ratio,
                  }));
                }}
                className={inputCls}
              >
                <option value="2x2">2×2 Photo Grid (4 photos)</option>
                <option value="strip-3-vertical">3-Photo Vertical Strip (3 photos)</option>
                <option value="strip-4-vertical">4-Photo Vertical Strip (4 photos)</option>
                <option value="strip-3-horizontal">3-Photo Horizontal Strip (3 photos)</option>
                <option value="portrait-editorial">Portrait Layout (Hero + 2)</option>
                <option value="landscape-postcard">Landscape Postcard (4 photos)</option>
                <option value="single-photo">Single-Photo Layout (1 hero)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Photo Shots Count</label>
              <input
                type="number"
                min={1}
                max={6}
                value={form.shots}
                onChange={(e) => setForm((p) => ({ ...p, shots: Number(e.target.value) }))}
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Width (px)</label>
              <input
                type="number"
                value={form.width}
                onChange={(e) => setForm((p) => ({ ...p, width: Number(e.target.value) }))}
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Height (px)</label>
              <input
                type="number"
                value={form.height}
                onChange={(e) => setForm((p) => ({ ...p, height: Number(e.target.value) }))}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Description</label>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Layout details and occasion notes"
              className={inputCls}
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm((p) => ({ ...p, active: e.target.checked }))}
              className="h-4 w-4 rounded accent-[#064E3B]"
            />
            Make template immediately available to customers
          </label>
        </div>
      </Modal>

      {/* PREVIEW COORDINATES MODAL */}
      {previewTemplate && (
        <Modal
          open={!!previewTemplate}
          onClose={() => setPreviewTemplate(null)}
          title={`Slot Blueprint: ${previewTemplate.name}`}
          subtitle={`${previewTemplate.width}×${previewTemplate.height}px • ${previewTemplate.slots?.length || 0} relative coordinate slots`}
          footer={
            <Button size="sm" onClick={() => setPreviewTemplate(null)}>
              Close
            </Button>
          }
        >
          <div className="space-y-3">
            <div className="relative mx-auto h-64 w-44 rounded-xl border-2 border-dashed border-[#C9A227] bg-slate-900 p-2 overflow-hidden shadow-inner">
              {previewTemplate.slots?.map((s, idx) => (
                <div
                  key={idx}
                  className="absolute rounded bg-emerald-500/30 border border-emerald-400 flex items-center justify-center text-[10px] font-bold text-white shadow-xs"
                  style={{
                    left: `${s.x * 100}%`,
                    top: `${s.y * 100}%`,
                    width: `${s.width * 100}%`,
                    height: `${s.height * 100}%`,
                  }}
                >
                  #{idx + 1}
                </div>
              ))}
              {previewTemplate.footerArea && (
                <div
                  className="absolute rounded bg-[#D4AF37]/20 border border-[#D4AF37] flex items-center justify-center text-[8px] font-bold text-[#D4AF37]"
                  style={{
                    left: `${previewTemplate.footerArea.x * 100}%`,
                    top: `${previewTemplate.footerArea.y * 100}%`,
                    width: `${previewTemplate.footerArea.width * 100}%`,
                    height: `${previewTemplate.footerArea.height * 100}%`,
                  }}
                >
                  FOOTER
                </div>
              )}
            </div>

            <p className="text-center text-xs text-slate-500">
              Slots automatically position captured photos into exact printable coordinates.
            </p>
          </div>
        </Modal>
      )}

      {/* DELETE MODAL */}
      <Modal
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        title="Delete Template"
        subtitle="This action will remove the template definition."
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteId(null)}
              className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <Button variant="danger" size="sm" onClick={handleDelete}>
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Are you sure you want to delete this template from the catalog?
        </p>
      </Modal>

      {dialog}
    </div>
  );
}
