import * as React from "react";
import { Check, Globe, ImagePlus, Link2, Lock, Mail, Plus, Trash2, Upload } from "lucide-react";
import { festitaCommunityAccentList, festitaCoverPresets } from "@festita/design-tokens";
import {
  EVENT_CATEGORIES,
  slugifyText,
  type CommunityAccentKey,
  type CommunityLinkDto,
  type CommunityPostingMode,
  type CommunityVisibility,
  type EventCategory,
} from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { EventPosterArt } from "@/components/EventPosterArt";
import { CommunityPennant } from "./CommunityPennant";
import { cn } from "@/lib/utils";

export interface CommunityFormState {
  name: string;
  slug: string;
  tagline: string;
  description: string;
  rules: string;
  links: CommunityLinkDto[];
  category: EventCategory;
  homeCity: string;
  visibility: CommunityVisibility;
  postingMode: CommunityPostingMode;
  accent: CommunityAccentKey;
  coverUrl: string | null;
  coverPreset: string;
  avatarUrl: string | null;
}

export interface CommunityFormFieldsProps {
  value: CommunityFormState;
  onChange: (next: CommunityFormState) => void;
  autoSlug?: boolean;
}

export function CommunityFormFields({
  value,
  onChange,
  autoSlug = false,
}: CommunityFormFieldsProps) {
  const { t } = useTranslation();
  const { toast } = useAuth();
  const [slugTouched, setSlugTouched] = React.useState(!autoSlug);
  const [uploadingCover, setUploadingCover] = React.useState(false);
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);
  const coverRef = React.useRef<HTMLInputElement | null>(null);
  const avatarRef = React.useRef<HTMLInputElement | null>(null);

  const patch = (partial: Partial<CommunityFormState>) => onChange({ ...value, ...partial });

  const handleUpload = async (file: File | undefined, kind: "cover" | "avatar") => {
    if (!file) return;
    const setBusy = kind === "cover" ? setUploadingCover : setUploadingAvatar;
    setBusy(true);
    try {
      const { url } = await getApiClient().uploadImage(file, kind, file.name);
      if (kind === "cover") patch({ coverUrl: url });
      else patch({ avatarUrl: url });
    } catch (err) {
      toast(err instanceof Error ? err.message : t("create.uploadFailedTitle"), "error");
    } finally {
      setBusy(false);
    }
  };

  const visibilityItems: Array<{
    id: CommunityVisibility;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "public", icon: Globe },
    { id: "approval", icon: Lock },
    { id: "invite_only", icon: Mail },
  ];

  const postingItems: CommunityPostingMode[] = ["all_members", "staff_only"];

  return (
    <div className="space-y-7">
      {/* Live identity preview banner */}
      <div
        className={cn(
          `community-accent-${value.accent}`,
          "relative overflow-hidden rounded-2xl bg-[var(--stage)] text-[var(--stage-foreground)]",
        )}
      >
        <div className="absolute inset-0">
          <EventPosterArt
            coverUrl={value.coverUrl}
            coverPreset={value.coverPreset}
            title={value.name || "Festita"}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0b1f1e]/25 via-[#0b1f1e]/60 to-[#0b1f1e]" />
        </div>
        <div className="relative flex items-end gap-5 px-6 pb-5 pt-0 min-h-[168px]">
          <div className="self-start">
            <CommunityPennant
              name={value.name || "Festita"}
              accent={value.accent}
              avatarUrl={value.avatarUrl}
              size="lg"
            />
          </div>
          <div className="min-w-0 pb-1">
            <p className="truncate font-display text-2xl font-extrabold leading-tight tracking-[-0.03em] sm:text-3xl">
              {value.name || t("communities.settings.namePlaceholder")}
            </p>
            <p className="mt-1 truncate text-xs text-[var(--stage-muted)]">
              {value.tagline || value.homeCity || t("communities.settings.taglinePlaceholder")}
            </p>
          </div>
        </div>
      </div>

      {/* Accent palette & Pennant image */}
      <div className="space-y-3">
        <label className="block text-[13px] font-bold text-[var(--muted-foreground)]">
          {t("communities.settings.accent")}
        </label>
        <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-8">
          {festitaCommunityAccentList.map((swatch) => {
            const selected = value.accent === swatch.id;
            return (
              <button
                key={swatch.id}
                type="button"
                onClick={() => patch({ accent: swatch.id })}
                className={cn(
                  "flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border p-2 transition-all",
                  selected
                    ? "border-[var(--foreground)] bg-[var(--secondary)] shadow-xs"
                    : "border-[var(--border)] bg-[var(--card)] hover:border-[var(--border-strong)]",
                )}
              >
                <span
                  className="relative grid h-8 w-6 place-items-center font-display text-[10px] font-extrabold"
                  style={{
                    backgroundColor: swatch.accent,
                    color: swatch.onAccent,
                    clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 79%, 0 100%)",
                  }}
                >
                  {selected ? <Check className="h-3 w-3 stroke-[3] -mt-1" /> : "Aa"}
                </span>
                <span className="text-[11px] font-bold text-[var(--foreground)]">{swatch.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            ref={avatarRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              void handleUpload(e.target.files?.[0], "avatar");
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full"
            disabled={uploadingAvatar}
            onClick={() => avatarRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            {uploadingAvatar ? t("common.uploadingPhoto") : t("communities.settings.uploadAvatar")}
          </Button>
          {value.avatarUrl && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full text-xs"
              onClick={() => patch({ avatarUrl: null })}
            >
              {t("communities.settings.removeAvatar")}
            </Button>
          )}
        </div>
      </div>

      {/* Cover preset + upload */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <label className="block text-[13px] font-bold text-[var(--muted-foreground)]">
            {t("communities.settings.cover")}
          </label>
          <input
            ref={coverRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              void handleUpload(e.target.files?.[0], "cover");
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 rounded-full text-xs"
            disabled={uploadingCover}
            onClick={() => coverRef.current?.click()}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            {uploadingCover ? t("common.uploadingPhoto") : t("common.changePhoto")}
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {festitaCoverPresets.map((preset) => {
            const active = !value.coverUrl && value.coverPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => patch({ coverPreset: preset.id, coverUrl: null })}
                className={cn(
                  "relative h-12 cursor-pointer overflow-hidden rounded-xl border transition-all",
                  active
                    ? "ring-2 ring-[var(--primary)] ring-offset-2 ring-offset-[var(--background)]"
                    : "border-[var(--border)] opacity-85 hover:opacity-100",
                )}
                style={{
                  background: `linear-gradient(135deg, ${preset.bg}, ${preset.bgEnd})`,
                }}
                title={preset.label}
              />
            );
          })}
        </div>
      </div>

      {/* Name & Slug */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[var(--foreground)]">
            {t("communities.settings.name")} *
          </label>
          <Input
            value={value.name}
            maxLength={80}
            placeholder={t("communities.settings.namePlaceholder")}
            onChange={(e) => {
              const name = e.target.value;
              if (!slugTouched) {
                patch({ name, slug: slugifyText(name, 44) });
              } else {
                patch({ name });
              }
            }}
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[var(--foreground)]">
            {t("communities.settings.slug")} *
          </label>
          <div className="flex items-center overflow-hidden rounded-[var(--radius-control)] border border-[var(--input)] bg-[var(--card)] focus-within:ring-2 focus-within:ring-[var(--ring)]">
            <span className="select-none bg-[var(--secondary)] px-3 py-2 text-xs font-semibold text-[var(--muted-foreground)]">
              {t("communities.settings.slugPrefix")}
            </span>
            <input
              value={value.slug}
              maxLength={48}
              onChange={(e) => {
                setSlugTouched(true);
                patch({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") });
              }}
              className="h-10 min-w-0 flex-1 bg-transparent px-2.5 text-sm font-semibold text-[var(--foreground)] outline-none"
              placeholder={t("communities.settings.slugPlaceholder")}
            />
          </div>
          <p className="text-[11px] text-[var(--muted-foreground)]">
            {t("communities.settings.slugHint")}
          </p>
        </div>
      </div>

      {/* Tagline & Home City */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[var(--foreground)]">
            {t("communities.settings.tagline")}
          </label>
          <Input
            value={value.tagline}
            maxLength={140}
            placeholder={t("communities.settings.taglinePlaceholder")}
            onChange={(e) => patch({ tagline: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[var(--foreground)]">
            {t("communities.settings.homeCity")} *
          </label>
          <Input
            value={value.homeCity}
            maxLength={100}
            placeholder={t("communities.settings.homeCityPlaceholder")}
            onChange={(e) => patch({ homeCity: e.target.value })}
          />
        </div>
      </div>

      {/* Category */}
      <div className="space-y-2">
        <label className="block text-xs font-bold text-[var(--foreground)]">
          {t("communities.settings.category")}
        </label>
        <div className="flex flex-wrap gap-2">
          {EVENT_CATEGORIES.map((cat) => {
            const active = value.category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => patch({ category: cat })}
                className={cn(
                  "h-8 cursor-pointer rounded-full border px-3.5 text-xs font-bold transition-colors",
                  active
                    ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)] dark:border-[var(--primary)] dark:bg-[var(--primary)] dark:text-[var(--primary-foreground)]"
                    : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]",
                )}
              >
                {t(`categories.${cat}`)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Visibility */}
      <div className="space-y-2">
        <label className="block text-xs font-bold text-[var(--foreground)]">
          {t("communities.settings.visibility")}
        </label>
        <div className="grid gap-2.5 sm:grid-cols-3">
          {visibilityItems.map(({ id, icon: Icon }) => {
            const selected = value.visibility === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => patch({ visibility: id })}
                className={cn(
                  "flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-all",
                  selected
                    ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)] dark:border-[var(--primary)] dark:bg-[var(--secondary)] dark:text-[var(--foreground)]"
                    : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:border-[var(--border-strong)]",
                )}
              >
                <div className="flex w-full items-center justify-between">
                  <Icon className="h-4 w-4" />
                  {selected && <Check className="h-4 w-4 text-[var(--accent)]" />}
                </div>
                <p className="text-sm font-extrabold">{t(`communities.visibility.${id}`)}</p>
                <p
                  className={cn(
                    "text-xs leading-snug",
                    selected ? "text-[var(--stage-muted)] dark:text-[var(--muted-foreground)]" : "text-[var(--muted-foreground)]",
                  )}
                >
                  {t(`communities.visibility.${id}Desc`)}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Posting mode */}
      <div className="space-y-2">
        <label className="block text-xs font-bold text-[var(--foreground)]">
          {t("communities.settings.postingMode")}
        </label>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {postingItems.map((mode) => {
            const selected = value.postingMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => patch({ postingMode: mode })}
                className={cn(
                  "flex cursor-pointer flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all",
                  selected
                    ? "border-[var(--stage)] bg-[var(--secondary)] text-[var(--foreground)]"
                    : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:border-[var(--border-strong)]",
                )}
              >
                <p className="text-sm font-bold">{t(`communities.postingMode.${mode}`)}</p>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {t(`communities.postingMode.${mode}Desc`)}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Description & Rules */}
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[var(--foreground)]">
            {t("communities.settings.description")}
          </label>
          <Textarea
            rows={4}
            maxLength={2500}
            value={value.description}
            placeholder={t("communities.settings.descriptionPlaceholder")}
            onChange={(e) => patch({ description: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[var(--foreground)]">
            {t("communities.settings.rules")}
          </label>
          <Textarea
            rows={3}
            maxLength={2500}
            value={value.rules}
            placeholder={t("communities.settings.rulesPlaceholder")}
            onChange={(e) => patch({ rules: e.target.value })}
          />
        </div>
      </div>

      {/* Links */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-1.5 text-xs font-bold text-[var(--foreground)]">
            <Link2 className="h-3.5 w-3.5" />
            {t("communities.settings.links")}
          </label>
          {value.links.length < 6 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 rounded-full text-xs"
              onClick={() => patch({ links: [...value.links, { label: "", url: "" }] })}
            >
              <Plus className="h-3 w-3" />
              {t("communities.settings.addLink")}
            </Button>
          )}
        </div>
        {value.links.map((link, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <Input
              value={link.label}
              maxLength={48}
              placeholder={t("communities.settings.linkLabelPlaceholder")}
              onChange={(e) => {
                const next = [...value.links];
                next[idx] = { ...link, label: e.target.value };
                patch({ links: next });
              }}
              className="w-40 shrink-0"
            />
            <Input
              value={link.url}
              maxLength={400}
              placeholder={t("communities.settings.linkUrlPlaceholder")}
              onChange={(e) => {
                const next = [...value.links];
                next[idx] = { ...link, url: e.target.value };
                patch({ links: next });
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => patch({ links: value.links.filter((_, i) => i !== idx) })}
              aria-label={t("communities.feed.remove")}
            >
              <Trash2 className="h-4 w-4 text-[var(--muted-foreground)]" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
