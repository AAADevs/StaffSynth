import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Package, Plus, Trash2 } from "lucide-react";
import type { Control } from "react-hook-form";
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

export const ASSET_CATEGORIES = [
  "Laptop",
  "Desktop",
  "Monitor",
  "Phone",
  "Tablet",
  "Headset",
  "Keyboard",
  "Mouse",
  "Access Card",
  "Docking Station",
  "Other",
] as const;

export const ASSET_CONDITIONS = ["New", "Good", "Fair", "Damaged"] as const;

export type AssetAllocationFormItem = {
  assetId?: string;
  name: string;
  category: string;
  serialNumber?: string;
  brand?: string;
  model?: string;
  condition?: string;
  notes?: string;
};

export type CatalogAsset = {
  id: string;
  name: string;
  category: string;
  serialNumber?: string | null;
  brand?: string | null;
  model?: string | null;
  status: string;
};

type EmployeeAssetAllocationStepProps = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  allocations: AssetAllocationFormItem[];
  onChange: (next: AssetAllocationFormItem[]) => void;
};

const LABEL_CLASS = "mb-1 block shrink-0 text-xs leading-5 text-[#f9faff]";

const emptyDraft = (): Omit<AssetAllocationFormItem, "assetId"> => ({
  name: "",
  category: "Laptop",
  serialNumber: "",
  brand: "",
  model: "",
  condition: "New",
  notes: "",
});

export function EmployeeAssetAllocationStep({
  control,
  allocations,
  onChange,
}: EmployeeAssetAllocationStepProps) {
  const [draft, setDraft] = useState(emptyDraft);

  const { data: availableAssets = [], isLoading } = useQuery<CatalogAsset[]>({
    queryKey: ["/api/assets", "AVAILABLE"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/assets?status=AVAILABLE");
      if (!res.ok) return [];
      return await res.json();
    },
  });

  const selectedIds = useMemo(
    () => new Set(allocations.map((a) => a.assetId).filter(Boolean) as string[]),
    [allocations],
  );

  const selectableAssets = useMemo(
    () =>
      availableAssets.filter(
        (asset) => asset.status === "AVAILABLE" || selectedIds.has(asset.id),
      ),
    [availableAssets, selectedIds],
  );

  const toggleCatalogAsset = (asset: CatalogAsset, checked: boolean) => {
    if (checked) {
      if (selectedIds.has(asset.id)) return;
      onChange([
        ...allocations,
        {
          assetId: asset.id,
          name: asset.name,
          category: asset.category,
          serialNumber: asset.serialNumber || "",
          brand: asset.brand || "",
          model: asset.model || "",
          condition: "Good",
          notes: "",
        },
      ]);
      return;
    }
    onChange(allocations.filter((item) => item.assetId !== asset.id));
  };

  const addNewAsset = () => {
    const name = draft.name.trim();
    const category = draft.category.trim();
    if (!name || !category) return;

    onChange([
      ...allocations,
      {
        name,
        category,
        serialNumber: draft.serialNumber?.trim() || "",
        brand: draft.brand?.trim() || "",
        model: draft.model?.trim() || "",
        condition: draft.condition || "New",
        notes: draft.notes?.trim() || "",
      },
    ]);
    setDraft(emptyDraft());
  };

  const removeAllocation = (index: number) => {
    onChange(allocations.filter((_, i) => i !== index));
  };

  const updateAllocation = (index: number, patch: Partial<AssetAllocationFormItem>) => {
    onChange(
      allocations.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  };

  return (
    <div className="space-y-4">
      <p
        className="text-[11px] text-[#676d7f] leading-4"
        style={{ fontFamily: "'Aeonik', sans-serif" }}
      >
        Optionally assign company assets (laptop, phone, access card, etc.) during
        onboarding. You can skip this step and allocate later.
      </p>

      <FormField
        control={control}
        name="assetAllocations"
        render={() => (
          <FormItem className="space-y-0">
            <FormMessage />
          </FormItem>
        )}
      />

      <div className="rounded-[12px] bg-[rgba(14,22,42,0.4)] p-4">
        <h4
          className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-[#b24cff]"
          style={{ fontFamily: "'Aeonik', sans-serif" }}
        >
          <Package className="h-3.5 w-3.5" />
          Available inventory
        </h4>

        {isLoading ? (
          <p className="text-xs text-[#676d7f]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Loading available assets…
          </p>
        ) : selectableAssets.length === 0 ? (
          <p className="text-xs text-[#676d7f]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            No available assets in inventory. Add a new asset below.
          </p>
        ) : (
          <div className="space-y-2">
            {selectableAssets.map((asset) => {
              const checked = selectedIds.has(asset.id);
              return (
                <label
                  key={asset.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-[10px] border border-transparent px-3 py-2 transition-colors",
                    checked
                      ? "bg-[rgba(178,76,255,0.12)] border-[rgba(178,76,255,0.35)]"
                      : "bg-[rgba(5,8,20,0.35)] hover:bg-[rgba(5,8,20,0.55)]",
                  )}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(value) => toggleCatalogAsset(asset, value === true)}
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-xs text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {asset.name}
                      <span className="ml-2 text-[#676d7f]">{asset.category}</span>
                    </p>
                    <p
                      className="mt-0.5 text-[11px] text-[#676d7f]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {[asset.brand, asset.model].filter(Boolean).join(" · ") || "—"}
                      {asset.serialNumber ? ` · SN ${asset.serialNumber}` : ""}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>

      <div className="rounded-[12px] bg-[rgba(14,22,42,0.4)] p-4">
        <h4
          className="mb-3 text-xs font-medium uppercase tracking-wide text-[#b24cff]"
          style={{ fontFamily: "'Aeonik', sans-serif" }}
        >
          Add new asset
        </h4>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Name
            </FormLabel>
            <Input
              value={draft.name}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="e.g. MacBook Pro 14"
              className="h-9 border-0 bg-[rgba(5,8,20,0.55)] text-xs text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            />
          </div>
          <div>
            <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Category
            </FormLabel>
            <Select
              value={draft.category}
              onValueChange={(value) => setDraft((d) => ({ ...d, category: value }))}
            >
              <SelectTrigger className="h-9 border-0 bg-[rgba(5,8,20,0.55)] text-xs text-[#f9faff]">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                {ASSET_CATEGORIES.map((category) => (
                  <SelectItem key={category} value={category}>
                    {category}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Serial number
            </FormLabel>
            <Input
              value={draft.serialNumber}
              onChange={(e) => setDraft((d) => ({ ...d, serialNumber: e.target.value }))}
              placeholder="Optional"
              className="h-9 border-0 bg-[rgba(5,8,20,0.55)] text-xs text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            />
          </div>
          <div>
            <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Condition
            </FormLabel>
            <Select
              value={draft.condition}
              onValueChange={(value) => setDraft((d) => ({ ...d, condition: value }))}
            >
              <SelectTrigger className="h-9 border-0 bg-[rgba(5,8,20,0.55)] text-xs text-[#f9faff]">
                <SelectValue placeholder="Condition" />
              </SelectTrigger>
              <SelectContent>
                {ASSET_CONDITIONS.map((condition) => (
                  <SelectItem key={condition} value={condition}>
                    {condition}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Brand
            </FormLabel>
            <Input
              value={draft.brand}
              onChange={(e) => setDraft((d) => ({ ...d, brand: e.target.value }))}
              placeholder="Optional"
              className="h-9 border-0 bg-[rgba(5,8,20,0.55)] text-xs text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            />
          </div>
          <div>
            <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Model
            </FormLabel>
            <Input
              value={draft.model}
              onChange={(e) => setDraft((d) => ({ ...d, model: e.target.value }))}
              placeholder="Optional"
              className="h-9 border-0 bg-[rgba(5,8,20,0.55)] text-xs text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            />
          </div>
        </div>
        <div className="mt-3">
          <FormLabel className={LABEL_CLASS} style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Notes
          </FormLabel>
          <Input
            value={draft.notes}
            onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
            placeholder="Optional handoff notes"
            className="h-9 border-0 bg-[rgba(5,8,20,0.55)] text-xs text-[#f9faff]"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          />
        </div>
        <button
          type="button"
          onClick={addNewAsset}
          disabled={!draft.name.trim()}
          className="mt-3 inline-flex h-9 items-center gap-2 rounded-[10px] bg-[rgba(178,76,255,0.2)] px-3 text-xs text-[#f9faff] transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40"
          style={{ fontFamily: "'Aeonik', sans-serif" }}
        >
          <Plus className="h-3.5 w-3.5" />
          Add to allocation list
        </button>
      </div>

      <div className="rounded-[12px] bg-[rgba(14,22,42,0.4)] p-4">
        <h4
          className="mb-3 text-xs font-medium uppercase tracking-wide text-[#b24cff]"
          style={{ fontFamily: "'Aeonik', sans-serif" }}
        >
          Allocated to this employee ({allocations.length})
        </h4>

        {allocations.length === 0 ? (
          <p className="text-xs text-[#676d7f]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            No assets selected yet.
          </p>
        ) : (
          <div className="space-y-3">
            {allocations.map((item, index) => (
              <div
                key={`${item.assetId || "new"}-${index}-${item.name}`}
                className="rounded-[10px] bg-[rgba(5,8,20,0.45)] p-3"
              >
                <div className="mb-2 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p
                      className="text-xs text-[#f9faff]"
                      style={{ fontFamily: "'Aeonik', sans-serif" }}
                    >
                      {item.name}
                      <span className="ml-2 text-[#676d7f]">{item.category}</span>
                    </p>
                    {item.serialNumber ? (
                      <p
                        className="mt-0.5 text-[11px] text-[#676d7f]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        SN {item.serialNumber}
                      </p>
                    ) : null}
                    {!item.assetId ? (
                      <p
                        className="mt-0.5 text-[10px] uppercase tracking-wide text-[#b24cff]"
                        style={{ fontFamily: "'Aeonik', sans-serif" }}
                      >
                        New asset
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeAllocation(index)}
                    className="rounded-md p-1.5 text-[#ff3e7a] hover:bg-[rgba(255,62,122,0.12)]"
                    aria-label="Remove asset"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <FormControl>
                    <Select
                      value={item.condition || "Good"}
                      onValueChange={(value) => updateAllocation(index, { condition: value })}
                    >
                      <SelectTrigger className="h-8 border-0 bg-[rgba(14,22,42,0.7)] text-[11px] text-[#f9faff]">
                        <SelectValue placeholder="Condition" />
                      </SelectTrigger>
                      <SelectContent>
                        {ASSET_CONDITIONS.map((condition) => (
                          <SelectItem key={condition} value={condition}>
                            {condition}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormControl>
                  <Input
                    value={item.notes || ""}
                    onChange={(e) => updateAllocation(index, { notes: e.target.value })}
                    placeholder="Handoff notes"
                    className="h-8 border-0 bg-[rgba(14,22,42,0.7)] text-[11px] text-[#f9faff]"
                    style={{ fontFamily: "'Aeonik', sans-serif" }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
