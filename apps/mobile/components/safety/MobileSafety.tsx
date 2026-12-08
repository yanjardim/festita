import * as React from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Check, X } from "lucide-react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { formatShortDate, normalizeLocale, useTranslation } from "@festita/i18n";
import {
  REPORT_REASONS,
  type BlockedUserDto,
  type CreateReportResponse,
  type ReportReason,
  type ReportTargetType,
  type UserSummary,
} from "@festita/shared";
import { Button } from "@/components/ui/button";
import { KeyboardFormScrollView, KeyboardSheetAvoider } from "@/components/ui/keyboard";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { mobileApi, useMobileAuth } from "@/lib/auth";

const C = festitaColors.light;

export interface MobileReportTarget {
  type: ReportTargetType;
  id: string;
  /** Whose content it is: named for profiles and offered for blocking afterwards. */
  person?: UserSummary | null;
  /** Community posts and replies can also go to that community's moderators. */
  moderators?: { communityName: string; send: (reasonText: string) => Promise<unknown> } | null;
}

/**
 * iOS drops a modal or alert presented while another one is still animating away (the message
 * sheet, the action sheet, the report sheet), so hand-offs between them wait for the dismissal.
 */
const afterDismiss = (fn: () => void) => {
  if (Platform.OS === "ios") setTimeout(fn, 400);
  else fn();
};

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** Report sheet: reason, optional details, send; then a confirmation that offers blocking. */
export function MobileReportSheet({
  target,
  onClose,
  onBlock,
}: {
  target: MobileReportTarget | null;
  onClose: () => void;
  onBlock: (person: UserSummary) => void;
}) {
  const { t } = useTranslation();
  const { user } = useMobileAuth();
  const [reason, setReason] = React.useState<ReportReason | null>(null);
  const [details, setDetails] = React.useState("");
  const [alsoModerators, setAlsoModerators] = React.useState(true);
  const [result, setResult] = React.useState<CreateReportResponse | null>(null);

  React.useEffect(() => {
    if (!target) return;
    setReason(null);
    setDetails("");
    setAlsoModerators(true);
    setResult(null);
  }, [target]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!target || !reason) throw new Error(t("safety.errorGeneric"));
      const trimmed = details.trim();
      const res = await mobileApi.createReport({
        targetType: target.type,
        targetId: target.id,
        reason,
        details: trimmed || undefined,
      });
      if (target.moderators && alsoModerators && !res.deduped) {
        const label = t(`safety.reasons.${reason}.label`);
        await target.moderators.send(trimmed ? `${label}: ${trimmed}` : label).catch(() => undefined);
      }
      return res;
    },
    onSuccess: setResult,
    onError: (err) => Alert.alert(t("common.tryAgain"), errorText(err, t("safety.errorGeneric"))),
  });

  const person = target?.person ?? null;
  const canOfferBlock = Boolean(person && user && person.id !== user.id);
  const title = target ? t(`safety.reportTitle.${target.type}`, { name: person?.displayName ?? "" }) : "";

  return (
    <Modal visible={Boolean(target)} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardSheetAvoider style={styles.sheet}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">
            {result ? t("safety.reportDialog.sentTitle") : title}
          </Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel={t("common.cancel")}>
            <X size={22} color={C.ink} />
          </Pressable>
        </View>

        {result ? (
          <View style={styles.sent} accessibilityLiveRegion="polite">
            <View style={styles.seal}>
              <Check size={30} color="#FFFFFF" strokeWidth={3} />
            </View>
            <Text style={styles.sentBody}>
              {result.deduped ? t("safety.reportDialog.duplicateBody") : t("safety.reportDialog.sentBody")}
            </Text>
            <View style={styles.sentActions}>
              <Button label={t("common.done")} variant="ink" onPress={onClose} />
              {canOfferBlock && person ? (
                <Button
                  label={t("safety.reportDialog.blockToo", { name: person.displayName })}
                  variant="outline"
                  onPress={() => {
                    onClose();
                    onBlock(person);
                  }}
                />
              ) : null}
            </View>
          </View>
        ) : (
          <KeyboardFormScrollView contentContainerStyle={styles.content}>
            <Text style={styles.description}>{t("safety.reportDialog.description")}</Text>
            <Text style={styles.label}>{t("safety.reportDialog.reasonLegend")}</Text>
            <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
              {REPORT_REASONS.map((value) => {
                const selected = reason === value;
                return (
                  <Pressable
                    key={value}
                    onPress={() => setReason(value)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    style={({ pressed }) => [styles.option, selected && styles.optionActive, pressed && { opacity: 0.85 }]}
                  >
                    <View style={[styles.radio, selected && styles.radioActive]}>
                      {selected ? <View style={styles.radioDot} /> : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.optionLabel}>{t(`safety.reasons.${value}.label`)}</Text>
                      <Text style={styles.optionHint}>{t(`safety.reasons.${value}.hint`)}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.label, { marginTop: 18 }]}>{t("safety.reportDialog.detailsLabel")}</Text>
            <TextInput
              value={details}
              onChangeText={setDetails}
              maxLength={1000}
              multiline
              placeholder={t("safety.reportDialog.detailsPlaceholder")}
              placeholderTextColor={C.graphite}
              style={styles.textarea}
              textAlignVertical="top"
            />

            {target?.moderators ? (
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  {t("safety.reportDialog.alsoModerators", { community: target.moderators.communityName })}
                </Text>
                <Switch
                  value={alsoModerators}
                  onValueChange={setAlsoModerators}
                  trackColor={{ true: C.fiesta, false: C.hairline }}
                />
              </View>
            ) : null}

            <View style={{ marginTop: 22 }}>
              <Button
                label={mutation.isPending ? t("safety.reportDialog.sending") : t("safety.reportDialog.submit")}
                disabled={!reason || mutation.isPending}
                onPress={() => mutation.mutate()}
                icon={mutation.isPending ? <ActivityIndicator color="#FFFFFF" size="small" /> : undefined}
              />
            </View>
          </KeyboardFormScrollView>
        )}
      </KeyboardSheetAvoider>
    </Modal>
  );
}

/**
 * Report and block from any screen. `openMenu` shows the native action sheet with the right
 * choices; `report` and `block` open the sheet or the block confirmation directly.
 */
export function useMobileSafety(options: { onBlocked?: (person: UserSummary) => void } = {}) {
  const { t } = useTranslation();
  const { user } = useMobileAuth();
  const queryClient = useQueryClient();
  const [reportTarget, setReportTarget] = React.useState<MobileReportTarget | null>(null);
  const onBlockedRef = React.useRef(options.onBlocked);
  onBlockedRef.current = options.onBlocked;

  const confirmBlock = React.useCallback(
    (person: UserSummary) => {
      const message = [
        t("safety.blockDialog.hideContent"),
        t("safety.blockDialog.noNotifications"),
        t("safety.blockDialog.endFriendship"),
        t("safety.blockDialog.notNotified"),
      ].join("\n\n");
      Alert.alert(t("safety.blockDialog.title", { name: person.displayName }), message, [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("safety.blockDialog.confirm"),
          style: "destructive",
          onPress: () => {
            mobileApi
              .blockUser(person.id)
              .then(() => {
                void queryClient.invalidateQueries({ queryKey: MOBILE_BLOCKS_QUERY_KEY });
                onBlockedRef.current?.(person);
                Alert.alert(t("safety.blockDialog.blockedToast", { name: person.displayName }));
              })
              .catch((err) => Alert.alert(t("common.tryAgain"), errorText(err, t("safety.errorGeneric"))));
          },
        },
      ]);
    },
    [queryClient, t],
  );
  const block = React.useCallback((person: UserSummary) => afterDismiss(() => confirmBlock(person)), [confirmBlock]);
  const report = React.useCallback(
    (target: MobileReportTarget) => afterDismiss(() => setReportTarget(target)),
    [],
  );

  const openMenu = React.useCallback(
    (target: MobileReportTarget, blockPerson?: UserSummary | null) => {
      if (!user) return;
      const canBlock = Boolean(blockPerson && blockPerson.id !== user.id);
      const reportLabel =
        target.type === "user" && target.person
          ? t("safety.reportPerson", { name: target.person.displayName })
          : t("safety.report");
      const blockLabel = blockPerson ? t("safety.blockPerson", { name: blockPerson.displayName }) : "";
      if (Platform.OS === "ios") {
        const options = [reportLabel, ...(canBlock ? [blockLabel] : []), t("common.cancel")];
        ActionSheetIOS.showActionSheetWithOptions(
          { options, cancelButtonIndex: options.length - 1, destructiveButtonIndex: canBlock ? 1 : undefined },
          (index) => {
            if (index === 0) report(target);
            else if (canBlock && index === 1 && blockPerson) block(blockPerson);
          },
        );
        return;
      }
      Alert.alert(t("safety.moreActions"), undefined, [
        { text: t("common.cancel"), style: "cancel" },
        ...(canBlock && blockPerson
          ? [{ text: blockLabel, style: "destructive" as const, onPress: () => block(blockPerson) }]
          : []),
        { text: reportLabel, onPress: () => report(target) },
      ]);
    },
    [block, report, t, user],
  );

  const element = (
    <MobileReportSheet target={reportTarget} onClose={() => setReportTarget(null)} onBlock={block} />
  );

  return { report, block, openMenu, element, signedIn: Boolean(user) };
}

export const MOBILE_BLOCKS_QUERY_KEY = ["mobile-blocks"] as const;

/** Profile section: blocked people with an unblock button each. */
export function MobileBlockedUsers() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: MOBILE_BLOCKS_QUERY_KEY, queryFn: () => mobileApi.listBlockedUsers() });
  const unblock = useMutation({
    mutationFn: (entry: BlockedUserDto) => mobileApi.unblockUser(entry.user.id),
    onSuccess: (_res, entry) => {
      void queryClient.invalidateQueries({ queryKey: MOBILE_BLOCKS_QUERY_KEY });
      Alert.alert(t("safety.blockedList.unblockedToast", { name: entry.user.displayName }));
    },
    onError: (err) => Alert.alert(t("common.tryAgain"), errorText(err, t("safety.errorGeneric"))),
  });
  const blocks = query.data?.blocks ?? [];

  return (
    <View style={styles.blockedCard}>
      <Text style={styles.blockedTitle} accessibilityRole="header">
        {t("safety.blockedList.title")}
      </Text>
      <Text style={styles.blockedSub}>{t("safety.blockedList.description")}</Text>
      {query.isLoading ? (
        <ActivityIndicator color={C.fiesta} style={{ marginTop: 12 }} />
      ) : blocks.length === 0 ? (
        <Text style={styles.blockedEmpty}>{t("safety.blockedList.empty")}</Text>
      ) : (
        blocks.map((entry) => (
          <View key={entry.user.id} style={styles.blockedRow}>
            <UserAvatar name={entry.user.displayName} avatarUrl={entry.user.avatarUrl} size={36} tone="neutral" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.blockedName} numberOfLines={1}>
                {entry.user.displayName}
              </Text>
              <Text style={styles.blockedMeta} numberOfLines={1}>
                {t("safety.blockedList.blockedOn", { date: formatShortDate(entry.createdAt, locale) })}
              </Text>
            </View>
            <Pressable
              onPress={() => unblock.mutate(entry)}
              disabled={unblock.isPending}
              accessibilityRole="button"
              accessibilityLabel={t("safety.blockedList.unblockPerson", { name: entry.user.displayName })}
              style={({ pressed }) => [styles.unblockBtn, pressed && { opacity: 0.8 }]}
            >
              <Text style={styles.unblockText}>{t("safety.blockedList.unblock")}</Text>
            </Pressable>
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: C.canvas },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 20, paddingBottom: 6 },
  title: { flex: 1, fontSize: 22, fontWeight: "800", letterSpacing: -0.5, color: C.ink },
  content: { padding: 20, paddingTop: 4, paddingBottom: 48 },
  description: { fontSize: 14, lineHeight: 20, color: C.graphite, marginBottom: 18 },
  label: { fontSize: 14, fontWeight: "800", color: C.ink, marginBottom: 8 },
  option: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  optionActive: { borderColor: C.fiesta, backgroundColor: C.fiestaTint },
  radio: {
    width: 18,
    height: 18,
    marginTop: 1,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: C.graphite,
    alignItems: "center",
    justifyContent: "center",
  },
  radioActive: { borderColor: C.fiesta },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.fiesta },
  optionLabel: { fontSize: 15, fontWeight: "700", color: C.ink },
  optionHint: { fontSize: 12, lineHeight: 16, color: C.graphite, marginTop: 2 },
  textarea: {
    minHeight: 96,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 15,
    color: C.ink,
  },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14 },
  switchLabel: { flex: 1, fontSize: 14, color: C.ink },
  sent: { alignItems: "center", paddingHorizontal: 24, paddingTop: 28, gap: 14 },
  seal: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: C.verdigris,
    alignItems: "center",
    justifyContent: "center",
  },
  sentBody: { fontSize: 15, lineHeight: 22, color: C.graphite, textAlign: "center", maxWidth: 340 },
  sentActions: { alignSelf: "stretch", gap: 10, marginTop: 8 },
  blockedCard: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 16,
  },
  blockedTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  blockedSub: { fontSize: 13, lineHeight: 18, color: C.graphite, marginTop: 4 },
  blockedEmpty: { fontSize: 13, color: C.graphite, marginTop: 12 },
  blockedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.hairline,
    marginTop: 10,
  },
  blockedName: { fontSize: 15, fontWeight: "700", color: C.ink },
  blockedMeta: { fontSize: 12, color: C.graphite },
  unblockBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
  },
  unblockText: { fontSize: 13, fontWeight: "700", color: C.ink },
});
