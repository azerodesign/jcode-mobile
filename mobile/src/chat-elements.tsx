import React, {useEffect, useState} from 'react';
import {BackHandler, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {Activity, Archive, ArrowLeft, ArrowUp, Check, ChevronDown, ChevronRight,
  CircleAlert, ClipboardList, Cpu, Download, Github, Play, Wifi, Zap, FileText, Image as ImageIcon, Menu, Plus, Settings, Square, Terminal, X} from './chat-icons';
import {commandSuggestions, insertMention, mentionSuffix} from './composer-context';
import Markdown from 'react-native-markdown-display';
import Animated, {FadeIn, FadeInDown, FadeOut, FadeOutDown, LinearTransition, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming} from 'react-native-reanimated';

export const colors = {
  success: '#A6FF45',
  bg: '#0D1117', panel: '#1C242D', raised: '#26313C', border: '#34404D',
  text: '#F2F5FA', secondary: '#A7B2C0', accent: '#7CFF24', danger: '#FF9D9D',
  deepGreen: '#38B914',
};

export type ToolStatus = 'running' | 'done' | 'error' | 'interrupted';

export type Message = {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'approval';
  content: string;
  requestId?: string;
  decision?: string;
  tool?: {name: string; status: ToolStatus};
};

export type DraftAttachment = {uri: string; name: string; size: number; type: string; base64?: string; status?: string};

export const ui = StyleSheet.create({
  text: {color: colors.text, fontSize: 16, lineHeight: 24},
  muted: {color: colors.secondary, fontSize: 14, lineHeight: 21},
  action: {minHeight: 48, minWidth: 48, paddingHorizontal: 14, borderRadius: 14, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.raised},
  actionText: {color: colors.text, fontSize: 14, fontWeight: '600'},
});

export function Action({label, onPress, primary, disabled, icon}: {
  label: string; onPress: () => void; primary?: boolean; disabled?: boolean; icon?: keyof typeof icons;
}) {
  const Glyph = icon && icons[icon];
  return (
    <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled}
      onPress={onPress} style={[ui.action, Glyph && styles.actionWithIcon, primary && styles.primary, disabled && styles.disabled]}>
      {Glyph && <Glyph size={18} color={primary ? colors.bg : colors.secondary} />}
      <Text style={[ui.actionText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>
  );
}

export function JcodeMark({large = false}: {large?: boolean}) {
  return (
    <View style={[styles.mark, large && styles.markLarge]}>
      <Image accessibilityIgnoresInvertColors accessible={false} resizeMode="contain"
        style={styles.markImage}
        source={require('../assets/logo-jcodemobile.png')} />
    </View>
  );
}

const icons = {menu: Menu, back: ArrowLeft, artifacts: Archive, settings: Settings,
  add: Plus, close: X, send: ArrowUp, stop: Square, photo: ImageIcon, file: FileText,
  model: Cpu, plan: ClipboardList, execute: Play, github: Github, command: Terminal,
  relay: Wifi, update: Download, motion: Zap};

export function IconAction({label, icon, onPress, primary, disabled, animated = false, expanded}: {
  label: string; icon: keyof typeof icons; onPress: () => void; primary?: boolean; disabled?: boolean;
  animated?: boolean; expanded?: boolean;
}) {
  const Glyph = icons[icon];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{disabled, expanded}} disabled={disabled} onPress={onPress}
      style={({pressed}) => [styles.iconAction, primary && styles.iconPrimary,
        disabled && primary && styles.iconInactive, pressed && styles.iconPressed]}>
      <Animated.View key={icon}
        entering={animated ? FadeIn.duration(150).reduceMotion(ReduceMotion.System) : undefined}
        exiting={animated ? FadeOut.duration(100).reduceMotion(ReduceMotion.System) : undefined}
        style={styles.icon}>
        <Glyph size={22} color={disabled ? colors.secondary : primary ? colors.bg : colors.text}
          fill={icon === 'stop' ? (disabled ? colors.secondary : colors.bg) : 'none'} />
      </Animated.View>
    </Pressable>
  );
}

// Native adaptations of the shadcn AI Elements Message and Confirmation patterns.
export function MessageView({message, onDecision, canDecide}: {
  message: Message; onDecision: (id: string, allow: boolean) => void; canDecide: boolean;
}) {
  if (message.role === 'approval') {
    return (
      <View style={styles.card}>
        <Text style={styles.label}>Izin diperlukan</Text>
        {message.content.split('\n').map((line, i) => (
          <Text key={i} selectable style={[
            ui.muted,
            line.startsWith('+') && !line.startsWith('+++') && styles.added,
            line.startsWith('-') && !line.startsWith('---') && styles.removed,
          ]}>{line}</Text>
        ))}
        {message.decision ? <Text style={ui.muted}>{message.decision}</Text> :
          <View style={styles.buttons}>
            <Action label="Tolak" disabled={!canDecide} onPress={() => onDecision(message.id, false)} />
            <Action label="Izinkan sekali" primary disabled={!canDecide} onPress={() => onDecision(message.id, true)} />
          </View>}
      </View>
    );
  }

  return (
    <View style={message.role === 'user' ? styles.user : styles.assistant}>
      {message.role === 'user'
        ? <Text selectable style={ui.text}>{message.content}</Text>
        : <View>
            <Text style={styles.assistantLabel}>jcode</Text>
            <Markdown style={markdownStyles}>{message.content}</Markdown>
          </View>}
    </View>
  );
}

const toolLabels = {
  running: 'Berjalan', done: 'Selesai', error: 'Gagal', interrupted: 'Terhenti',
} satisfies Record<ToolStatus, string>;

export function groupChatMessages(messages: Message[]) {
  const groups: {id: string; messages: Message[]}[] = [];
  for (const message of messages) {
    const previous = groups.at(-1);
    if (message.role === 'tool' && previous?.messages[0].role === 'tool') {
      previous.messages.push(message);
    } else {
      groups.push({id: message.id, messages: [message]});
    }
  }
  return groups;
}

// Native counterpart to AI Elements Tool. Keep output behind disclosure controls.
export function ToolActivity({messages, reduceMotion}: {messages: Message[]; reduceMotion: boolean}) {
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState<string>();
  const count = (status: ToolStatus) => messages.filter(message => message.tool?.status === status).length;
  const running = count('running');
  const failed = count('error');
  const stopped = count('interrupted');
  const details = [running ? `${running} berjalan` : '', failed ? `${failed} gagal` : '',
    stopped ? `${stopped} terhenti` : '', count('done') ? `${count('done')} selesai` : ''].filter(Boolean).join(' · ');
  const caret = expanded ? <ChevronDown size={18} color={colors.secondary} />
    : <ChevronRight size={18} color={colors.secondary} />;

  return (
    <View style={styles.activityCard}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Aktivitas tool, ${details}`}
        accessibilityState={{expanded}} onPress={() => setExpanded(value => !value)} style={styles.activityHeader}>
        <View style={styles.activityBadge}>
          <Terminal size={18} color={running ? colors.accent : colors.secondary} />
        </View>
        <View style={styles.activityBody}>
          <Text style={styles.activityTitle}>{messages.length === 1 ? messages[0].tool?.name : `${messages.length} aktivitas tool`}</Text>
          <Text style={[ui.muted, failed > 0 && styles.activityError]}>{details}</Text>
        </View>
        {caret}
      </Pressable>
      {expanded && <Animated.View
        entering={reduceMotion ? undefined : FadeInDown.duration(150).reduceMotion(ReduceMotion.System)}
        exiting={reduceMotion ? undefined : FadeOut.duration(100).reduceMotion(ReduceMotion.System)}>
        {messages.map(message => {
          const status = message.tool?.status ?? 'done';
          const isOpen = openId === message.id;
          const Indicator = status === 'done' ? Check : status === 'error' ? CircleAlert : status === 'running' ? Activity : Square;
          const tint = status === 'error' ? colors.danger : status === 'interrupted' ? colors.secondary : colors.accent;
          return (
            <View key={message.id} style={styles.activityItem}>
              <Pressable accessibilityRole="button" accessibilityLabel={`${message.tool?.name ?? 'Tool'}, ${toolLabels[status]}`} accessibilityState={{expanded: isOpen, disabled: !message.content}}
                disabled={!message.content} onPress={() => setOpenId(isOpen ? undefined : message.id)}
                style={styles.activityRow}>
                <Indicator size={16} color={tint} />
                <Text style={[styles.activityBody, styles.activityName]}>{message.tool?.name || 'Tool'}</Text>
                <Text style={ui.muted}>{toolLabels[status]}</Text>
                {!!message.content && (isOpen ? <ChevronDown size={15} color={colors.secondary} />
                  : <ChevronRight size={15} color={colors.secondary} />)}
              </Pressable>
              {isOpen && <Text selectable style={styles.activityOutput}>{message.content}</Text>}
            </View>
          );
        })}
      </Animated.View>}
    </View>
  );
}

export function MenuRow({icon, label, detail, selected, onPress}: {
  icon: keyof typeof icons; label: string; detail?: string; selected?: boolean; onPress: () => void;
}) {
  const Glyph = icons[icon];
  return (
    <Pressable accessibilityRole="button" accessibilityState={{selected}} onPress={onPress}
      style={({pressed}) => [styles.menuRow, pressed && styles.menuPressed]}>
      <View style={[styles.menuGlyph, selected && styles.menuGlyphSelected]}>
        <Glyph size={19} color={selected ? colors.accent : colors.secondary} />
      </View>
      <View style={styles.activityBody}>
        <Text style={styles.activityTitle} numberOfLines={1}>{label}</Text>
        {!!detail && <Text style={ui.muted} numberOfLines={2}>{detail}</Text>}
      </View>
      {selected ? <Check size={18} color={colors.accent} /> : <ChevronRight size={17} color={colors.secondary} />}
    </Pressable>
  );
}

export function PromptInput({draft, onChange, onSend, onStop, busy, disabled, canStop, attachments = [], onPick, onRemove, agentMode, onMode, onModels, activeModel, githubRepo, mentionPaths = [], allowRuntime = false, active = true, reduceMotion = false}: {
  draft: string; onChange: (value: string) => void; onSend: () => void; onStop: () => void;
  busy: boolean; disabled: boolean; canStop: boolean; attachments?: DraftAttachment[];
  onPick?: (kind: 'photo' | 'file') => void; onRemove?: (uri: string) => void;
  agentMode?: 'plan' | 'execute'; onMode?: (mode: 'plan' | 'execute') => void;
  onModels?: () => void; activeModel?: string; githubRepo?: string; mentionPaths?: string[];
  allowRuntime?: boolean; active?: boolean; reduceMotion?: boolean;
}) {
  const [menu, setMenu] = useState<'attachment' | 'mode'>();
  const [dismissedDraft, setDismissedDraft] = useState<string>();
  const slash = /^\/([^\s]*)$/.exec(draft)?.[1];
  const mention = slash === undefined ? mentionSuffix(draft) : undefined;
  const suggestions = active && !busy && !menu && dismissedDraft !== draft
    ? slash !== undefined ? 'commands' : mention !== undefined ? 'mentions' : undefined
    : undefined;
  const shownMenu = menu ?? suggestions;
  const commands = slash === undefined ? [] :
    commandSuggestions(slash).filter(command => command.group === 'local' || allowRuntime);
  const showGithub = mention !== undefined && githubRepo &&
    (`github ${githubRepo}`.toLowerCase().includes(mention.toLowerCase()) ||
      githubRepo.toLowerCase().includes(mention.toLowerCase()));

  useEffect(() => {
    if (!active || busy) setMenu(undefined);
    if (!active || !shownMenu || busy) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setMenu(undefined);
      setDismissedDraft(draft);
      return true;
    });
    return () => back.remove();
  }, [active, busy, shownMenu, draft]);
  const [inputHeight, setInputHeight] = useState(48);
  const height = useSharedValue(48);
  useEffect(() => {
    height.value = reduceMotion ? inputHeight : withTiming(inputHeight, {
      duration: 160, reduceMotion: ReduceMotion.System,
    });
  }, [height, inputHeight, reduceMotion]);
  const animatedInput = useAnimatedStyle(() => ({height: height.value}));
  const hasPendingAttachments = attachments.some(item => !item.base64);

  return (
    <View style={styles.composer}>
      {shownMenu && <Animated.View key={shownMenu} collapsable={false}
        entering={reduceMotion ? undefined : FadeInDown.duration(170).reduceMotion(ReduceMotion.System)}
        exiting={reduceMotion ? undefined : FadeOutDown.duration(120).reduceMotion(ReduceMotion.System)}
        style={[styles.composerMenu, shownMenu !== 'attachment' && styles.wideMenu]}>
        <ScrollView keyboardShouldPersistTaps="always" style={styles.menuScroll}>
          {shownMenu === 'attachment' ? <>
            <MenuRow label="Foto" icon="photo" onPress={() => {setMenu(undefined); onPick?.('photo');}} />
            <MenuRow label="File" icon="file" onPress={() => {setMenu(undefined); onPick?.('file');}} />
          </> : shownMenu === 'mode' ? <>
            <MenuRow label="Plan" icon="plan" detail="Analisis dan susun langkah" selected={agentMode === 'plan'}
              onPress={() => {setMenu(undefined); onMode?.('plan');}} />
            <MenuRow label="Execute" icon="execute" detail="Kerjakan tugas dengan aturan izin sesi"
              selected={agentMode === 'execute'} onPress={() => {setMenu(undefined); onMode?.('execute');}} />
          </> : shownMenu === 'commands' ? (
            commands.length ? commands.map(command => (
              <MenuRow key={command.name} label={`/${command.name}`} icon="command" detail={command.label}
                onPress={() => {const value = `/${command.name} `; setDismissedDraft(value); onChange(value);}} />
            )) : <Text style={styles.menuHint}>Perintah tidak ditemukan.</Text>
          ) : <>
            {showGithub && <MenuRow icon="github" label={githubRepo} detail="Referensi repo GitHub"
              onPress={() => onChange(insertMention(draft, `https://github.com/${githubRepo}`))} />}
            {mentionPaths.map(path => <MenuRow key={path} icon="file" label={path} detail="File sesi"
              onPress={() => onChange(insertMention(draft, `\`${path}\``))} />)}
            {!showGithub && !mentionPaths.length &&
              <Text style={styles.menuHint}>Ketik nama file sesi, atau tambahkan repo GitHub di Pengaturan.</Text>}
          </>}
        </ScrollView>
      </Animated.View>}
      <Animated.View style={styles.attachments}
        layout={reduceMotion ? undefined : LinearTransition.duration(165).reduceMotion(ReduceMotion.System)}>
        {attachments.map((item, index) => (
          <Animated.View key={item.uri} style={styles.attachment}
            entering={reduceMotion ? undefined : FadeInDown.duration(150)
              .delay(Math.min(index, 3) * 30).reduceMotion(ReduceMotion.System)}
            exiting={reduceMotion ? undefined : FadeOutDown.duration(130).reduceMotion(ReduceMotion.System)}
            layout={reduceMotion ? undefined : LinearTransition.duration(165).reduceMotion(ReduceMotion.System)}>
            {item.type.startsWith('image/')
              ? <Image source={{uri: item.uri}} style={styles.thumb} />
              : <View style={styles.fileGlyph}><FileText size={20} color={colors.accent} /></View>}
            <View style={styles.attachmentMeta}>
              <Text numberOfLines={1} style={styles.attachmentName}>{item.name}</Text>
              <Text style={styles.attachmentSize}>{item.status || `${Math.ceil(item.size / 1024)} KB`}</Text>
            </View>
            <IconAction label={`Hapus ${item.name}`} icon="close" onPress={() => onRemove?.(item.uri)} />
          </Animated.View>
        ))}
      </Animated.View>
      <View style={styles.composerRow}>
        {onPick && <IconAction label="Tambah lampiran" icon={menu === 'attachment' ? 'close' : 'add'}
          expanded={menu === 'attachment'} disabled={busy}
          onPress={() => setMenu(current => current === 'attachment' ? undefined : 'attachment')} />}
        {onMode && <Pressable accessibilityRole="button"
          accessibilityLabel={`Pilih mode, saat ini ${agentMode === 'plan' ? 'Plan' : 'Execute'}`}
          accessibilityState={{disabled: busy, expanded: menu === 'mode'}} disabled={busy}
          onPress={() => setMenu(current => current === 'mode' ? undefined : 'mode')} style={styles.modeButton}>
          <View style={styles.modeChip}>
            {agentMode === 'plan' ? <ClipboardList size={15} color={colors.accent} />
              : <Play size={15} color={colors.accent} />}
            <ChevronDown size={12} color={colors.secondary} />
          </View>
        </Pressable>}
        <Animated.View style={[styles.inputWrapper, animatedInput]}>
          <TextInput accessibilityLabel="Prompt untuk jcode" multiline value={draft} onChangeText={value => {setMenu(undefined); setDismissedDraft(undefined); onChange(value);}}
            onFocus={() => setMenu(undefined)}
            onContentSizeChange={event => {
              setInputHeight(Math.max(48, Math.min(112, Math.ceil(event.nativeEvent.contentSize.height))));
            }}
            scrollEnabled={inputHeight >= 112}
            placeholder="Kirim pesan ke jcode…" placeholderTextColor={colors.secondary} style={styles.input} />
        </Animated.View>
        {onModels && <IconAction label={activeModel ? `Model, saat ini ${activeModel}` : 'Pilih model'}
          icon="model" disabled={busy || disabled} onPress={onModels} />}
        <IconAction label={busy ? 'Stop' : 'Kirim'} icon={busy ? 'stop' : 'send'} primary animated={!reduceMotion} onPress={busy ? onStop : onSend}
          disabled={busy ? !canStop : disabled || hasPendingAttachments || (!draft.trim() && !attachments.length)} />
      </View>
    </View>
  );
}

const markdownStyles = StyleSheet.create({
  body: {color: colors.text, fontSize: 16, lineHeight: 24},
  link: {color: colors.success},
  code_inline: {color: colors.text, backgroundColor: colors.raised, fontFamily: 'monospace'},
  code_block: {color: colors.text, backgroundColor: colors.panel, borderColor: colors.border},
  fence: {color: colors.text, backgroundColor: colors.panel, borderColor: colors.border},
  blockquote: {backgroundColor: colors.panel, borderColor: colors.border},
});

const styles = StyleSheet.create({
  mark: {width: 32, height: 32, borderRadius: 10, backgroundColor: '#090909', overflow: 'hidden'},
  markLarge: {width: 68, height: 68, borderRadius: 20, borderWidth: 1, borderColor: colors.border},
  markImage: {width: '100%', height: '100%'},
  iconAction: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24},
  iconPrimary: {backgroundColor: colors.accent},
  iconInactive: {backgroundColor: colors.raised},
  iconPressed: {opacity: 0.68},
  icon: {position: 'absolute'},
  actionWithIcon: {flexDirection: 'row', gap: 8},
  primary: {backgroundColor: colors.accent},
  primaryText: {color: '#0D1117'},
  disabled: {opacity: 0.45},
  user: {alignSelf: 'flex-end', maxWidth: '88%', backgroundColor: colors.raised, padding: 13, borderRadius: 18},
  assistant: {gap: 8, alignSelf: 'stretch', paddingVertical: 4},
  assistantLabel: {fontSize: 12, color: colors.secondary, fontWeight: '700', marginBottom: 4},
  card: {gap: 5, backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 13},
  label: {color: colors.accent, fontWeight: '700', fontSize: 15},
  added: {backgroundColor: '#17352b', color: '#b1f2d3', fontFamily: 'monospace'},
  removed: {backgroundColor: '#382226', color: colors.danger, fontFamily: 'monospace'},
  activityCard: {borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, borderRadius: 16},
  activityHeader: {flexDirection: 'row', gap: 10, minHeight: 60, padding: 10, alignItems: 'center'},
  activityBadge: {width: 36, height: 36, borderRadius: 11, backgroundColor: colors.bg,
    alignItems: 'center', justifyContent: 'center'},
  activityBody: {flex: 1},
  activityTitle: {color: colors.text, fontSize: 15, fontWeight: '700'},
  activityName: {color: colors.text, fontSize: 14},
  activityError: {color: colors.danger},
  activityItem: {borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border},
  activityRow: {flexDirection: 'row', gap: 8, paddingHorizontal: 12, minHeight: 48, alignItems: 'center'},
  activityOutput: {backgroundColor: colors.bg, color: colors.secondary, padding: 10, margin: 10,
    borderRadius: 8, fontFamily: 'monospace', fontSize: 12, lineHeight: 18},
  buttons: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8},
  composer: { borderRadius: 22,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, padding: 6},
  composerMenu: {position: 'absolute', bottom: '100%', left: 0, marginBottom: 8,
    minWidth: 160, padding: 6, gap: 4, borderRadius: 16, elevation: 6, zIndex: 2,
    backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1},
  composerRow: {flexDirection: 'row', alignItems: 'flex-end', gap: 4},
  modeButton: {minHeight: 48, minWidth: 48, justifyContent: 'center'},
  modeChip: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3,
    paddingVertical: 8, borderRadius: 12, backgroundColor: colors.raised},
  wideMenu: {right: 0},
  menuScroll: {maxHeight: 240},
  menuRow: {flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, minHeight: 52},
  menuPressed: {backgroundColor: colors.raised, borderRadius: 10},
  menuGlyph: {width: 34, height: 34, borderRadius: 10, backgroundColor: colors.bg,
    justifyContent: 'center', alignItems: 'center'},
  menuGlyphSelected: {backgroundColor: colors.raised},
  menuHint: {color: colors.secondary, padding: 12},

  inputWrapper: {flex: 1, minWidth: 0},
  attachments: {gap: 6}, attachment: {flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.bg, borderRadius: 12, padding: 7},
  thumb: {width: 42, height: 42, borderRadius: 8}, fileGlyph: {width: 42, height: 42, alignItems: 'center', justifyContent: 'center'},
  attachmentMeta: {flex: 1}, attachmentName: {color: colors.text, fontSize: 12, fontWeight: '600'}, attachmentSize: {color: colors.secondary, fontSize: 11},
  input: {flex: 1, paddingHorizontal: 6, paddingVertical: 12,
    color: colors.text, fontSize: 16, lineHeight: 22, textAlignVertical: 'top'},
});
