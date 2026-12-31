import { ModalPanel } from './modal-panel';
import { useCallback, useEffect, useId, useRef, useState, type ComponentRef } from 'react';
import {
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pressable, Text } from './locale-ui';
import { useLocale, type LanguageChoice } from './locale';
import { useAuth } from './auth';
import { useTheme, type ThemeChoice } from './theme';
import { saveProfilePreferences, useCredential, useProfile } from './queries';
import { api, json } from './api';
import { useMotionPaused } from './motion';
import { ui } from './ui-tokens';
import { ChatGptIcon, type ChatGptIconName } from './chatgpt-icons';
import { Button, Copy, ErrorNotice, Field } from './ui';
import { ReadFailure } from './read-failure';
import { showToast } from './toast';
import { TimezonePickerModal, deviceTimezone } from './timezone-picker';
import type { Integration } from './types';

export type SettingsTab = 'general' | 'key' | 'connections' | 'data' | 'account';

const generativeUiDescription =
  'Allow rich components in new chat responses. This may use more tokens.';

const tabs: { id: SettingsTab; label: string; icon: ChatGptIconName }[] = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'key', label: 'OpenRouter key', icon: 'sliders' },
  { id: 'connections', label: 'Connections', icon: 'globe' },
  { id: 'data', label: 'Data & account', icon: 'library' },
  { id: 'account', label: 'Your account', icon: 'projects' },
];

function SettingRow({
  label,
  description,
  descriptionId,
  inline = false,
  children,
}: {
  label: string;
  description?: string;
  descriptionId?: string;
  inline?: boolean;
  children: React.ReactNode;
}) {
  const { colors: c } = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: ui.gap.large,
        paddingVertical: inline ? 10 : 12,
        flexDirection: inline ? 'row' : 'column',
        alignItems: inline ? 'center' : 'stretch',
        borderColor: c.borderSubtle,
        borderWidth: 1,
        backgroundColor: c.raised,
        borderRadius: ui.radius.card,
        gap: 8,
      }}
    >
      <View style={{ gap: 4, flexShrink: 1, flexGrow: inline ? 1 : 0 }}>
        <Text style={{ fontSize: ui.type.label, fontWeight: '600', color: c.text }}>{label}</Text>
        {description && (
          <Text nativeID={descriptionId} style={{ fontSize: ui.type.caption, color: c.muted, lineHeight: 18 }}>
            {description}
          </Text>
        )}
      </View>
      {children}
    </View>
  );
}

export function SettingsContent({
  initialTab = 'general',
  onClose,
}: {
  initialTab?: SettingsTab;
  onClose?: () => void;
}) {
  const router = useRouter();
  const { choice, saveLanguage, t } = useLocale();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [languageBusy, setLanguageBusy] = useState(false);
  const [pendingUi, setPendingUi] = useState<boolean>();
  const generativeUiBusy = pendingUi !== undefined;
  const themeIntent = useRef(0);
  const cache = useQueryClient();
  const auth = useAuth();
  const ownerId = auth.session?.user.id;
  const profile = useProfile();
  const generativeUiDescriptionId = useId();
  const describeSwitch = useCallback(
    (node: ComponentRef<typeof Switch> | null) => {
      if (typeof HTMLElement !== 'undefined' && node instanceof HTMLElement)
        node.setAttribute('aria-describedby', generativeUiDescriptionId);
    },
    [generativeUiDescriptionId],
  );
  const saved = useCredential();
  const { setChoice, colors: c } = useTheme();
  const wide = useWindowDimensions().width >= ui.desktop;

  const [key, setKey] = useState('');
  const [show, setShow] = useState(false);
  const [timezone, setTimezone] = useState(deviceTimezone());
  const [timezoneOpen, setTimezoneOpen] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');

  const integration = useQuery({
    queryKey: ['integration'],
    queryFn: () => api<Integration>('/v1/integrations/google'),
    enabled: tab === 'connections',
    refetchInterval: (query) => query.state.status === 'error' ? false : 5000,
    retry: false,
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (profile.data?.timezone) setTimezone(profile.data.timezone);
    else if (!profile.data) setTimezone(deviceTimezone());
  }, [profile.data]);

  async function saveKey() {
    if (!saved.isSuccess || busy) return;
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      await api(
        '/v1/credentials/openrouter',
        json('PUT', { api_key: key }, saved.data.version),
      );
      setKey('');
      setNotice('Key saved securely.');
      await cache.invalidateQueries({ queryKey: ['credential'] });
      await cache.invalidateQueries({ queryKey: ['models'] });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function appearance(theme: ThemeChoice) {
    if (!profile.data || profile.data.id !== ownerId) return;
    const intent = ++themeIntent.current;
    setError(null);
    try {
      const current = await saveProfilePreferences(cache, profile.data, { theme });
      if (intent !== themeIntent.current || current?.id !== ownerId || current.theme !== theme) return;
      setChoice(theme);
      showToast('Appearance updated.');
    } catch (e) {
      if (intent === themeIntent.current) setError(e);
    }
  }

  const saveGenerativeUi = useCallback(
    async (enabled: boolean) => {
      if (!profile.data || profile.data.id !== ownerId || generativeUiBusy) return;
      setPendingUi(enabled);
      setError(null);
      try {
        await saveProfilePreferences(cache, profile.data, { generative_ui: enabled });
      } catch (e) {
        setError(e);
      } finally {
        setPendingUi(undefined);
      }
    },
    [cache, generativeUiBusy, ownerId, profile.data],
  );

  async function saveTimezone(next = timezone) {
    if (!profile.data || profile.data.id !== ownerId) return;
    try {
      await saveProfilePreferences(cache, profile.data, { timezone: next });
      showToast('Timezone saved.');
    } catch (e) {
      setError(e);
    }
  }

  async function connectGoogle(capability: 'gmail' | 'calendar') {
    if (!integration.isSuccess || busy) return;
    setBusy(true);
    setError(null);
    try {
      const value = await api<{ authorization_url: string }>(
        '/v1/integrations/google/connect',
        json('POST', { capability, return_target: Platform.OS === 'web' ? 'web' : 'native' }),
      );
      if (Platform.OS === 'web') window.location.assign(value.authorization_url);
      else await Linking.openURL(value.authorization_url);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function disconnectGoogle(capability: 'gmail' | 'calendar') {
    if (!integration.isSuccess || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api(
        `/v1/integrations/google/capabilities/${capability}`,
        json('DELETE', undefined, integration.data.version),
      );
      await cache.invalidateQueries({ queryKey: ['integration'] });
      await cache.invalidateQueries({ queryKey: ['capabilities'] });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function removeAccount() {
    if (!profile.data) return;
    setBusy(true);
    try {
      await api('/v1/account', json('DELETE', { confirmation: 'DELETE' }, profile.data.version));
      await auth.signOut();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: wide ? 20 : 12,
          height: wide ? 56 : 52,
          borderBottomWidth: wide ? StyleSheet.hairlineWidth : 0,
          borderBottomColor: c.border,
        }}
      >
        {!wide &&
          (tab === 'general' ? (
            <View style={{ width: ui.target }} />
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back to settings"
              hitSlop={5}
              onPress={() => setTab('general')}
              style={({ hovered, pressed }) => [
                styles.headerButton,
                { backgroundColor: pressed || hovered ? c.hover : c.control },
              ]}
            >
              <View style={{ transform: [{ rotate: '180deg' }] }}>
                <ChatGptIcon name="chevronRight" size={ui.icon.secondary} color={c.text} />
              </View>
            </Pressable>
          ))}
        <Text
          accessibilityRole="header"
          style={{
            flex: 1,
            textAlign: wide ? 'left' : 'center',
            fontSize: wide ? 18 : 17,
            fontWeight: '600',
            color: c.text,
          }}
        >
          Settings
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={onClose ? 'Close dialog' : 'Back to conversations'}
          hitSlop={5}
          onPress={onClose ?? (() => router.replace('/'))}
          style={({ hovered, pressed }) => [
            styles.headerButton,
            { backgroundColor: pressed || hovered ? c.hover : c.control },
          ]}
        >
          <ChatGptIcon name="close" size={ui.icon.secondary} color={c.text} />
        </Pressable>
      </View>

      <View
        style={{ flex: 1, flexDirection: wide ? 'row' : 'column', minHeight: 0 }}
      >
        {/* Left Navigation Column */}
        {wide ? (
          <View
            style={{
              width: 200,
              borderRightWidth: StyleSheet.hairlineWidth,
              borderRightColor: c.border,
              padding: 10,
              gap: 2,
            }}
          >
            {tabs.map((item) => {
              const active = tab === item.id;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setTab(item.id)}
                  style={({ hovered }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    height: 38,
                    paddingHorizontal: 10,
                    borderRadius: ui.radius.row,
                    backgroundColor: active ? c.selected : hovered ? c.hover : 'transparent',
                  })}
                >
                  <ChatGptIcon name={item.icon} size={16} color={active ? c.text : c.muted} />
                  <Text
                    style={{
                      fontSize: ui.type.action,
                      fontWeight: active ? '500' : '400',
                      color: active ? c.text : c.muted,
                    }}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {/* Right Content Column */}
        <ScrollView
          key={tab}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1, minHeight: 0, minWidth: 0 }}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: wide ? 12 : 8,
            paddingBottom: 24,
            gap: wide ? 12 : 8,
          }}
        >
          <ErrorNotice error={error ?? profile.error} />
          {!!notice && (
            <View
              style={{
                marginTop: 12,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: ui.radius.row,
                backgroundColor: c.successSoft,
              }}
            >
              <Text style={{ fontSize: ui.type.caption, color: c.successText }}>{notice}</Text>
            </View>
          )}

          {tab === 'general' && (
            <>
              <SettingRow label="Appearance">
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {(['system', 'light', 'dark'] as ThemeChoice[]).map((theme) => (
                    <Button
                      key={theme}
                      disabled={!profile.data}
                      selected={profile.data?.theme === theme}
                      secondary={profile.data?.theme !== theme}
                      onPress={() => void appearance(theme)}
                    >
                      {theme[0]!.toUpperCase() + theme.slice(1)}
                    </Button>
                  ))}
                </View>
              </SettingRow>

              <SettingRow
                inline
                label="Generative UI"
                description={generativeUiDescription}
                descriptionId={generativeUiDescriptionId}
              >
                <Switch
                  ref={Platform.OS === 'web' ? describeSwitch : undefined}
                  accessibilityLabel={t('Generative UI')}
                  accessibilityHint={Platform.select({ native: t(generativeUiDescription) })}
                  disabled={!profile.data || generativeUiBusy}
                  onValueChange={saveGenerativeUi}
                  value={pendingUi ?? (profile.data?.generative_ui === true)}
                />
              </SettingRow>

              <SettingRow
                label="Language"
                description="Automatic language follows your device language and region. Your choice syncs across devices."
              >
                <View
                  role="radiogroup"
                  accessibilityLabel={t('Language')}
                  style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}
                >
                  {(['auto', 'ru', 'en'] as LanguageChoice[]).map((value) => (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      aria-checked={choice === value}
                      accessibilityState={{ checked: choice === value, disabled: languageBusy }}
                      disabled={languageBusy}
                      onPress={() => {
                        setError(null);
                        setLanguageBusy(true);
                        void saveLanguage(value)
                          .then(() => showToast('Language saved.'))
                          .catch(setError)
                          .finally(() => setLanguageBusy(false));
                      }}
                      style={{
                        paddingHorizontal: 14,
                        paddingVertical: 9,
                        borderRadius: ui.radius.pill,
                        borderWidth: 1,
                        borderColor: choice === value ? c.text : c.border,
                        backgroundColor: choice === value ? c.selected : 'transparent',
                      }}
                    >
                      <Text style={{ fontSize: ui.type.action, color: c.text }}>
                        {value === 'auto' ? 'Automatic' : value === 'ru' ? 'Русский' : 'English'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </SettingRow>

              <SettingRow inline label="Calendar timezone">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Calendar timezone"
                  onPress={() => setTimezoneOpen(true)}
                  style={({ pressed, hovered }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    maxWidth: '60%',
                    minHeight: 40,
                    paddingHorizontal: 6,
                    borderRadius: 12,
                    backgroundColor: pressed || hovered ? c.hover : 'transparent',
                  })}
                >
                  <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: ui.type.action, color: c.muted }}>
                    {timezone || deviceTimezone()}
                  </Text>
                  <ChatGptIcon name="chevronRight" size={15} color={c.muted} />
                </Pressable>
              </SettingRow>
              {!wide && (
                <View
                  style={{
                    borderRadius: ui.radius.card,
                    borderColor: c.borderSubtle,
                    borderWidth: 1,
                    overflow: 'hidden',
                    backgroundColor: c.raised,
                  }}
                >
                  {tabs.slice(1).map((item, index) => (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={item.label}
                      onPress={() => setTab(item.id)}
                      style={({ hovered, pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        paddingHorizontal: 16,
                        minHeight: 48,
                        borderTopWidth: index ? StyleSheet.hairlineWidth : 0,
                        borderColor: c.border,
                        backgroundColor: hovered || pressed ? c.hover : 'transparent',
                      })}
                    >
                      <ChatGptIcon name={item.icon} size={19} color={c.muted} />
                      <Text style={{ flex: 1, fontSize: ui.type.label, color: c.text }}>{item.label}</Text>
                      <ChatGptIcon name="chevronRight" size={16} color={c.muted} />
                    </Pressable>
                  ))}
                </View>
              )}
              <TimezonePickerModal
                visible={timezoneOpen}
                value={timezone || deviceTimezone()}
                onClose={() => setTimezoneOpen(false)}
                onSelect={(zone) => void saveTimezone(zone)}
              />
            </>
          )}

          {tab === 'key' && (
            <SettingRow
              label="OpenRouter key"
              description="Your key is encrypted on the server. Model requests use your OpenRouter balance. Other service costs are separate."
            >
              {saved.isPending && <Copy small muted>Checking the OpenRouter key…</Copy>}
              <ReadFailure queries={[saved]} message="Could not check the OpenRouter key." />
              {saved.data && (saved.isSuccess || saved.data.configured) && (
                <Copy small muted>
                  {!saved.data.configured
                    ? 'No key connected'
                    : saved.data.source === 'managed'
                      ? saved.data.has_personal_key
                        ? 'Using an administrator key. Your saved key is not in use.'
                        : 'Using an administrator key.'
                      : `Connected · ••••${saved.data.last_four ?? ''}`}
                </Copy>
              )}
              <Field
                accessibilityLabel="OpenRouter API key"
                editable={saved.isSuccess && !busy}
                placeholder="New OpenRouter API key"
                value={key}
                onChangeText={setKey}
                secureTextEntry={!show}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Button secondary onPress={() => setShow(!show)}>
                  {show ? 'Hide key' : 'Show key'}
                </Button>
                <Button disabled={!saved.isSuccess || busy || !key.trim()} onPress={() => void saveKey()}>
                  {busy ? 'Validating…' : 'Save key'}
                </Button>
                {saved.data?.has_personal_key && (
                  <Button
                    secondary
                    disabled={!saved.isSuccess || busy}
                    onPress={() =>
                      void api(
                        '/v1/credentials/openrouter',
                        json('DELETE', undefined, saved.data.version),
                      )
                        .then(() => {
                          setNotice('Key removed. Active requests are stopping.');
                          void cache.invalidateQueries({ queryKey: ['credential'] });
                          cache.removeQueries({ queryKey: ['models'] });
                        })
                        .catch(setError)
                    }
                  >
                    Remove key and stop active tasks
                  </Button>
                )}
                <Button
                  secondary
                  onPress={() => void Linking.openURL('https://openrouter.ai/settings/keys')}
                >
                  Manage OpenRouter balance & keys ↗
                </Button>
              </View>
            </SettingRow>
          )}

          {tab === 'connections' && (
            <>
              <SettingRow
                label="Google connections"
                description="Connect only the services you want the agent to use. Writes require a separate confirmation in the chat."
              >
                {integration.isPending && <Copy small muted>Checking Google connections…</Copy>}
                <ReadFailure queries={[integration]} message="Could not check Google connections." />
                {integration.data?.account_email && (
                  <Copy small>Connected account: {integration.data.account_email}</Copy>
                )}
              </SettingRow>
              {(['gmail', 'calendar'] as const).map((capability) => (
                <SettingRow
                  key={capability}
                  label={capability === 'gmail' ? 'Gmail' : 'Google Calendar'}
                  description={
                    capability === 'gmail'
                      ? 'Search and read messages, prepare drafts, and send approved plain-text emails.'
                      : 'Read primary-calendar events, check availability, and create or update approved events.'
                  }
                >
                  {integration.data && (integration.isSuccess || integration.data.capabilities[capability]) && (
                    <Copy small muted>
                      {integration.data.capabilities[capability]
                        ? integration.data.status === 'reauth_required'
                          ? 'Authorization expired — reconnect'
                          : 'Connected'
                        : 'Not connected'}
                    </Copy>
                  )}
                  {integration.isSuccess && (
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                      {integration.data.capabilities[capability] && (
                        <Button secondary disabled={busy} onPress={() => void disconnectGoogle(capability)}>
                          Disconnect and stop related tasks
                        </Button>
                      )}
                      <Button disabled={busy} onPress={() => void connectGoogle(capability)}>
                        {integration.data.capabilities[capability] ? 'Reconnect' : 'Connect'}
                      </Button>
                    </View>
                  )}
                </SettingRow>
              ))}
              <View style={{ paddingTop: 12 }}>
                <Copy small muted>
                  Disconnecting stops new actions immediately. Already submitted operations may
                  finish. When the last service is disconnected, the server also attempts to revoke
                  its Google grant.
                </Copy>
              </View>
            </>
          )}

          {tab === 'data' && (
            <>
              <SettingRow
                label="Stored data"
                description="Conversations, documents, and tool results are stored on the server to sync across devices. Keys and integration credentials are encrypted. Relevant content is sent to the model and tools used by your requests."
              >
                <Copy small muted>
                  Delete a conversation from its Tools menu to remove that chat and its documents.
                  Deleting a document removes the original and retrieval index; existing answers can
                  still quote it until the conversation is deleted.
                </Copy>
              </SettingRow>
              <SettingRow
                label="Delete your account"
                description="Access is disabled immediately and running tasks are stopped. The server removes your stored data and attempts Google revocation. Upload-token expiry can delay physical cleanup for up to two hours; provider outages can extend revocation retries up to 24 hours. Backups expire within 30 days and operational logs within 14 days under the deployment policy."
              >
                <Copy small muted>
                  Sent emails, calendar changes, and provider-retained data are not undone by
                  deleting the account.
                </Copy>
                <Field
                  accessibilityLabel="Type DELETE to confirm account deletion"
                  placeholder="Type DELETE to confirm"
                  value={confirmation}
                  onChangeText={setConfirmation}
                  autoCapitalize="characters"
                />
                <View style={{ flexDirection: 'row' }}>
                  <Button
                    danger
                    disabled={busy || confirmation !== 'DELETE'}
                    onPress={() => void removeAccount()}
                  >
                    {busy ? 'Deleting…' : 'Permanently delete account'}
                  </Button>
                </View>
              </SettingRow>
            </>
          )}

          {tab === 'account' && (
            <SettingRow label="Your account">
              <Copy translate={false}>
                {profile.data?.display_name ?? auth.session?.user.email ?? t('Your account')}
              </Copy>
              <Copy small muted>
                {auth.session?.user.email}
              </Copy>
              {profile.data?.is_admin && (
                <View style={{ flexDirection: 'row' }}>
                  <Button
                    secondary
                    onPress={() => {
                      onClose?.();
                      router.push('/admin' as Href);
                    }}
                  >
                    Admin Panel
                  </Button>
                </View>
              )}
              <View style={{ flexDirection: 'row' }}>
                <Button secondary onPress={() => void auth.signOut()}>
                  Sign out
                </Button>
              </View>
            </SettingRow>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headerButton: {
    width: ui.target,
    height: ui.target,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export function SettingsModal({
  visible,
  close,
  initialTab = 'general',
}: {
  visible: boolean;
  close: () => void;
  initialTab?: SettingsTab;
}) {
  const { isDark } = useTheme();
  const reduced = useMotionPaused();
  const [bodyReady, setBodyReady] = useState(false);


  useEffect(() => {
    if (!visible) {
      setBodyReady(false);
      return;
    }
    if (reduced) {
      setBodyReady(true);
      return;
    }
    const t = setTimeout(() => setBodyReady(true), 100);
    return () => clearTimeout(t);
  }, [visible, reduced]);

  return (
    <ModalPanel
      visible={visible}
      close={close}
      testID="settings-modal"
      tall
      desktopStyle={{ maxWidth: 740, height: 620, maxHeight: '100%' }}
    >
      {bodyReady ? (
        <SettingsContent initialTab={initialTab} onClose={close} />
      ) : (
        <View style={{ padding: 22, gap: 12, justifyContent: 'center' }}>
          {[0.55, 0.9, 0.75, 0.85].map((w, i) => (
            <View
              key={i}
              style={{
                height: 14,
                width: `${w * 100}%`,
                borderRadius: 7,
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(13,13,13,0.08)',
              }}
            />
          ))}
        </View>
      )}
    </ModalPanel>
  );
}
