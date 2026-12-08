import * as React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, KeyRound, MailCheck } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { ApiError } from "@festita/api-client";
import { mobileApi } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input, TicketCard } from "@/components/ui/card";
import { KeyboardFormScrollView } from "@/components/ui/keyboard";

const C = festitaColors.light;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Requests a password reset email. The link in the email opens the web reset page,
 * where the new password is set; the person then signs in here with it.
 */
export default function ForgotPasswordScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = React.useState(typeof params.email === "string" ? params.email : "");
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const send = async (raw: string) => {
    const address = raw.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(address)) {
      setError(t("account.forgot.invalidEmail"));
      return;
    }
    setSending(true);
    setError(null);
    try {
      await mobileApi.requestPasswordReset(address);
      setSentTo(address);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 400 ? err.message : t("account.forgot.failed"));
    } finally {
      setSending(false);
    }
  };

  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/profile"));

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable
          onPress={goBack}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel={t("account.backToSignIn")}
          hitSlop={8}
        >
          <ArrowLeft size={20} color={C.stageInk} />
        </Pressable>
      </View>
      <KeyboardFormScrollView contentContainerStyle={styles.content}>
        <TicketCard style={styles.card}>
          {sentTo ? (
            <View accessibilityLiveRegion="polite" style={styles.stack}>
              <View style={[styles.icon, { backgroundColor: C.verdigrisTint }]}>
                <MailCheck size={20} color={C.verdigrisDeep} />
              </View>
              <Text style={styles.title} accessibilityRole="header">
                {t("account.forgot.sentTitle")}
              </Text>
              <Text style={styles.body}>{t("account.forgot.sentBody", { email: sentTo })}</Text>
              <Text style={styles.hint}>{t("account.forgot.sentHint")}</Text>
              {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
              <Button
                label={sending ? t("account.forgot.sending") : t("account.forgot.resend")}
                variant="outline"
                disabled={sending}
                onPress={() => void send(sentTo)}
              />
              <Button label={t("account.backToSignIn")} onPress={goBack} />
            </View>
          ) : (
            <View style={styles.stack}>
              <View style={[styles.icon, { backgroundColor: C.fiestaTint }]}>
                <KeyRound size={20} color={C.fiesta} />
              </View>
              <Text style={styles.title} accessibilityRole="header">
                {t("account.forgot.title")}
              </Text>
              <Text style={styles.body}>{t("account.forgot.subtitle")}</Text>
              <Text style={styles.label}>{t("auth.emailLabel")}</Text>
              <Input
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                placeholder={t("auth.emailPlaceholder")}
                value={email}
                onChangeText={setEmail}
                returnKeyType="send"
                onSubmitEditing={() => void send(email)}
                accessibilityLabel={t("auth.emailLabel")}
              />
              {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
              <Button
                label={sending ? t("account.forgot.sending") : t("account.forgot.submit")}
                disabled={sending || email.trim().length === 0}
                onPress={() => void send(email)}
              />
            </View>
          )}
        </TicketCard>
      </KeyboardFormScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.stage },
  header: { paddingHorizontal: 12, paddingVertical: 8 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: festitaRadii.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(248, 246, 241, 0.12)",
  },
  content: { padding: 16, flexGrow: 1, backgroundColor: C.canvas, borderRadius: 26 },
  card: { marginTop: 8 },
  stack: { gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 22, fontWeight: "800", color: C.ink, letterSpacing: -0.4 },
  body: { fontSize: 14, lineHeight: 20, color: C.graphite },
  hint: { fontSize: 12, lineHeight: 17, color: C.graphite },
  label: { fontSize: 12, fontWeight: "700", color: C.ink, marginTop: 4 },
  error: { fontSize: 13, fontWeight: "700", color: C.crimson },
});
