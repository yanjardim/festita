import * as React from "react";
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, X } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { ApiError } from "@festita/api-client";
import type { AccountDeletionBlockerDto } from "@festita/shared";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { resolveMobileWebUrl } from "@/lib/config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/card";

const C = festitaColors.light;
const BLOCKERS_KEY = ["account", "deletion-blockers"] as const;

/** Profile danger zone: permanent account deletion behind a password confirmation. */
export function MobileDeleteAccountSection() {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t("account.delete.sectionTitle")}</Text>
      <View style={styles.card}>
        <Text style={styles.body}>{t("account.delete.sectionBody")}</Text>
        <Pressable
          onPress={() => setOpen(true)}
          style={({ pressed }) => [styles.dangerRow, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
        >
          <View style={styles.dangerIcon}>
            <Trash2 size={16} color={C.crimson} />
          </View>
          <Text style={styles.dangerText}>{t("account.delete.openButton")}</Text>
        </Pressable>
        <Pressable
          onPress={() => void Linking.openURL(`${resolveMobileWebUrl()}/privacidade#excluir-conta`)}
          accessibilityRole="link"
          hitSlop={6}
        >
          <Text style={styles.link}>{t("account.delete.learnMore")}</Text>
        </Pressable>
      </View>
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setOpen(false)}
      >
        {open ? <DeleteAccountSheet onClose={() => setOpen(false)} /> : null}
      </Modal>
    </View>
  );
}

function BlockerList({ blockers, onOpen }: { blockers: AccountDeletionBlockerDto[]; onOpen: (path: string) => void }) {
  const { t } = useTranslation();
  return (
    <View style={styles.blockers} accessibilityRole="alert">
      <Text style={styles.blockersTitle}>{t("account.delete.blockedTitle")}</Text>
      <Text style={styles.blockersBody}>{t("account.delete.blockedBody")}</Text>
      {blockers.map((blocker) => (
        <View key={blocker.code} style={{ gap: 6, marginTop: 8 }}>
          <Text style={styles.blockerReason}>{t(`account.delete.blockers.${blocker.code}`)}</Text>
          <View style={styles.chips}>
            {blocker.items.map((item) => (
              <Pressable
                key={item.id}
                style={styles.chip}
                accessibilityRole="link"
                onPress={() =>
                  onOpen(blocker.code === "owns_community" ? `/community/${item.slug}` : `/event/${item.slug}`)
                }
              >
                <Text style={styles.chipText} numberOfLines={1}>
                  {item.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function DeleteAccountSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { deleteAccount } = useMobileAuth();
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const blockersQuery = useQuery({
    queryKey: BLOCKERS_KEY,
    queryFn: () => mobileApi.getAccountDeletionBlockers(),
    staleTime: 0,
  });
  const blockers = blockersQuery.data?.blockers ?? [];

  const openPath = (path: string) => {
    onClose();
    router.push(path as never);
  };

  const submit = async () => {
    if (!password) return setError(t("account.delete.passwordRequired"));
    setDeleting(true);
    setError(null);
    try {
      await deleteAccount(password);
      queryClient.clear();
      onClose();
      router.replace("/");
    } catch (err) {
      if (err instanceof ApiError && err.code === "invalid_password") {
        setError(t("account.delete.invalidPassword"));
      } else if (err instanceof ApiError && err.status === 409) {
        await blockersQuery.refetch();
      } else {
        setError(err instanceof Error ? err.message : t("common.tryAgain"));
      }
      setDeleting(false);
    }
  };

  return (
    <SafeAreaView style={styles.sheet} edges={["top", "bottom"]}>
      <View style={styles.sheetHeader}>
        <Text style={styles.sheetTitle} accessibilityRole="header">
          {t("account.delete.dialogTitle")}
        </Text>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("account.delete.keepAccount")}>
          <X size={22} color={C.ink} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
        <Text style={styles.body}>{t("account.delete.dialogIntro")}</Text>
        <View style={{ gap: 8 }}>
          {(
            [
              "account.delete.consequenceProfile",
              "account.delete.consequenceEvents",
              "account.delete.consequenceRsvps",
              "account.delete.consequenceContent",
            ] as const
          ).map((key) => (
            <View key={key} style={styles.bulletRow}>
              <View style={styles.bullet} />
              <Text style={styles.bulletText}>{t(key)}</Text>
            </View>
          ))}
        </View>

        {blockersQuery.isPending ? (
          <View style={styles.checking} accessibilityLiveRegion="polite">
            <ActivityIndicator color={C.graphite} />
            <Text style={styles.body}>{t("account.delete.checking")}</Text>
          </View>
        ) : blockers.length > 0 ? (
          <>
            <BlockerList blockers={blockers} onOpen={openPath} />
            <Button label={t("account.delete.keepAccount")} variant="outline" onPress={onClose} />
          </>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={styles.label}>{t("account.delete.passwordLabel")}</Text>
            <Input
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              textContentType="password"
              value={password}
              onChangeText={setPassword}
              returnKeyType="done"
              onSubmitEditing={() => void submit()}
              accessibilityLabel={t("account.delete.passwordLabel")}
            />
            {error ? (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
            <Button
              label={deleting ? t("account.delete.deleting") : t("account.delete.confirmButton")}
              variant="destructive"
              disabled={deleting || !password}
              onPress={() => void submit()}
            />
            <Button label={t("account.delete.keepAccount")} variant="outline" disabled={deleting} onPress={onClose} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  sectionTitle: { fontSize: 15, fontWeight: "800", color: C.ink, paddingHorizontal: 2 },
  card: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.crimsonTint,
    padding: 14,
    gap: 12,
  },
  body: { fontSize: 13, lineHeight: 19, color: C.graphite },
  dangerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  dangerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: C.crimsonTint,
    alignItems: "center",
    justifyContent: "center",
  },
  dangerText: { fontSize: 14, fontWeight: "700", color: C.crimson },
  link: { fontSize: 12, fontWeight: "700", color: C.graphite, textDecorationLine: "underline" },
  sheet: { flex: 1, backgroundColor: C.canvas },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: C.hairline,
  },
  sheetTitle: { fontSize: 20, fontWeight: "800", color: C.ink, letterSpacing: -0.4 },
  sheetContent: { padding: 18, gap: 16, paddingBottom: 32 },
  bulletRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  bullet: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.crimson, marginTop: 7 },
  bulletText: { flex: 1, fontSize: 14, lineHeight: 20, color: C.ink },
  checking: { flexDirection: "row", gap: 10, alignItems: "center" },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  error: { fontSize: 13, fontWeight: "700", color: C.crimson },
  blockers: {
    backgroundColor: C.marigoldTint,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.marigold,
    padding: 14,
  },
  blockersTitle: { fontSize: 14, fontWeight: "800", color: C.ink },
  blockersBody: { fontSize: 12, color: C.marigoldInk, marginTop: 2 },
  blockerReason: { fontSize: 13, fontWeight: "700", color: C.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    maxWidth: "100%",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  chipText: { fontSize: 12, fontWeight: "700", color: C.ink },
});
