import * as React from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { Mail } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";

const C = festitaColors.light;

/** Profile nudge until the account email is confirmed. Never blocks anything. */
export function MobileVerifyEmailBanner() {
  const { t } = useTranslation();
  const { user } = useMobileAuth();
  const [sending, setSending] = React.useState(false);
  const [sent, setSent] = React.useState(false);

  if (!user || user.emailVerified) return null;

  const resend = async () => {
    setSending(true);
    try {
      await mobileApi.sendVerificationEmail(user.email);
      setSent(true);
    } catch (err) {
      Alert.alert(t("account.verify.bannerTitle"), err instanceof Error ? err.message : t("common.tryAgain"));
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={styles.banner}>
      <View style={styles.row}>
        <View style={styles.icon}>
          <Mail size={16} color={C.ink} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t("account.verify.bannerTitle")}</Text>
          <Text style={styles.body}>
            {sent
              ? t("account.verify.resentToast", { email: user.email })
              : t("account.verify.bannerBody", { email: user.email })}
          </Text>
        </View>
      </View>
      <Button
        label={sending ? t("account.verify.resending") : t("account.verify.resend")}
        variant="outline"
        compact
        disabled={sending}
        onPress={() => void resend()}
        style={{ alignSelf: "flex-start" }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: C.marigoldTint,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.marigold,
    padding: 14,
    gap: 10,
  },
  row: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: C.marigold,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 14, fontWeight: "800", color: C.ink },
  body: { fontSize: 12, lineHeight: 17, color: C.marigoldInk, marginTop: 2 },
});
