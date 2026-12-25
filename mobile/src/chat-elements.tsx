import React from 'react';
import {Image, Pressable, StyleSheet, Text, TextInput, View} from 'react-native';
import Animated, {useAnimatedStyle, useSharedValue, withTiming} from 'react-native-reanimated';

export const colors = {
  success: '#A6FF45',
  bg: '#0D1117', panel: '#1C242D', raised: '#26313C', border: '#34404D',
  text: '#F2F5FA', secondary: '#A7B2C0', accent: '#7CFF24', danger: '#FF9D9D',
  deepGreen: '#38B914',
};

export type Message = {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'approval';
  content: string;
  requestId?: string;
  decision?: string;
};

export type DraftAttachment = {uri: string; name: string; size: number; type: string; base64?: string; status?: string};

export const ui = StyleSheet.create({
  text: {color: colors.text, fontSize: 16, lineHeight: 24},
  muted: {color: colors.secondary, fontSize: 14, lineHeight: 21},
  action: {minHeight: 48, minWidth: 48, paddingHorizontal: 14, borderRadius: 14, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.raised},
  actionText: {color: colors.text, fontSize: 14, fontWeight: '600'},
});

export function Action({label, onPress, primary, disabled}: {
  label: string; onPress: () => void; primary?: boolean; disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled}
      onPress={onPress} style={[ui.action, primary && styles.primary, disabled && styles.disabled]}>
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

export function IconAction({label, icon, onPress, primary, disabled}: {
  label: string; icon: string; onPress: () => void; primary?: boolean; disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
      style={({pressed}) => [styles.iconAction, primary && styles.iconPrimary,
        disabled && primary && styles.iconInactive, pressed && styles.iconPressed]}>
      <Text style={[styles.icon, primary && styles.primaryText, disabled && styles.iconDisabled]}>{icon}</Text>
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
  if (message.role === 'tool') {
    return <Text selectable style={[ui.muted, styles.tool]}>{message.content}</Text>;
  }
  return (
    <View style={message.role === 'user' ? styles.user : styles.assistant}>
      <MarkdownMessage content={message.content} role={message.role} />
    </View>
  );
}

function MarkdownMessage({content, role}: {content: string; role: Message['role']}) {
  if (role === 'user') return <Text selectable style={ui.text}>{content}</Text>;
  const parts = content.split(/```/);
  return <View style={styles.markdown}>{parts.map((part, index) => {
    if (index % 2 === 1) {
      const lines = part.split('\n');
      const language = /^[\w#+.-]+$/.test(lines[0]?.trim() ?? '') ? lines.shift() : '';
      return (
        <View key={`code-${index}`} style={styles.codeBlock}>
          {!!language && <Text style={styles.codeLanguage}>{language}</Text>}
          <Text selectable style={styles.code}>{lines.join('\n').trimEnd()}</Text>
        </View>
      );
    }
    if (!part) return null;
    return <Text key={`text-${index}`} selectable style={ui.text}>{part}</Text>;
  })}</View>;
}

export function PromptInput({draft, onChange, onSend, onStop, busy, disabled, canStop, attachments = [], onAdd, onAddFile, onRemove, agentMode, onMode, reduceMotion = false}: {
  draft: string; onChange: (value: string) => void; onSend: () => void; onStop: () => void;
  busy: boolean; disabled: boolean; canStop: boolean; attachments?: DraftAttachment[];
  onAdd?: () => void; onAddFile?: () => void; onRemove?: (uri: string) => void; agentMode?: 'plan' | 'execute'; onMode?: (mode: 'plan' | 'execute') => void; reduceMotion?: boolean;
}) {
  const systemReducedMotion = false;
  const immediate = reduceMotion || systemReducedMotion;
  const height = useSharedValue(draft.split('\n').length > 3 ? 108 : draft.length > 70 ? 82 : 54);
  height.value = immediate ? (draft.split('\n').length > 3 ? 108 : draft.length > 70 ? 82 : 54) : withTiming(draft.split('\n').length > 3 ? 108 : draft.length > 70 ? 82 : 54, {duration: 160});
  const animatedInput = useAnimatedStyle(() => ({height: height.value}));
  return (
    <View style={styles.composer}>
      <View style={styles.composerTop}>
        <Pressable accessibilityRole="button" accessibilityLabel="Tambah foto atau file" onPress={onAdd} style={styles.addButton}><Text style={styles.addText}>＋</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Pilih mode, saat ini ${agentMode === 'plan' ? 'Plan' : 'Execute'}`} onPress={() => onMode?.(agentMode || 'execute')} style={styles.modeChip}>
          <Text style={styles.modeTextActive}>{agentMode === 'plan' ? 'Plan' : 'Execute'}⌄</Text>
        </Pressable>
      </View>
      {!!attachments.length && <View style={styles.attachments}>{attachments.map(item => <View key={item.uri} style={styles.attachment}>{item.type.startsWith('image/') ? <Image source={{uri: item.uri}} style={styles.thumb} /> : <Text style={styles.fileGlyph}>▣</Text>}<View style={styles.attachmentMeta}><Text numberOfLines={1} style={styles.attachmentName}>{item.name}</Text><Text style={styles.attachmentSize}>{item.status || `${Math.ceil(item.size / 1024)} KB`}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={`Hapus ${item.name}`} onPress={() => onRemove?.(item.uri)}><Text style={styles.remove}>×</Text></Pressable></View>)}</View>}
      <Animated.View style={animatedInput}><TextInput accessibilityLabel="Prompt untuk jcode" multiline value={draft} onChangeText={onChange}
        placeholder="Kirim pesan ke jcode…" placeholderTextColor={colors.secondary} style={styles.input} /></Animated.View>
      <IconAction label={busy ? 'Stop' : 'Kirim'} icon={busy ? '■' : '↑'} primary onPress={busy ? onStop : onSend}
        disabled={busy ? !canStop : disabled || !draft.trim()} />
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {width: 32, height: 32, borderRadius: 10, backgroundColor: '#090909', overflow: 'hidden'},
  markLarge: {width: 68, height: 68, borderRadius: 20, borderWidth: 1, borderColor: colors.border},
  markImage: {width: '100%', height: '100%'},
  iconAction: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24},
  iconPrimary: {backgroundColor: colors.accent},
  iconInactive: {backgroundColor: colors.raised},
  iconPressed: {opacity: 0.68},
  icon: {fontSize: 24, lineHeight: 30, color: '#0D1117', textAlign: 'center', fontWeight: '700'},
  iconDisabled: {color: colors.secondary},
  primary: {backgroundColor: colors.accent},
  primaryText: {color: '#0D1117'},
  disabled: {opacity: 0.45},
  user: {alignSelf: 'flex-end', maxWidth: '88%', backgroundColor: colors.raised, padding: 13, borderRadius: 18},
  assistant: {gap: 8, alignSelf: 'stretch', paddingVertical: 4},
  markdown: {gap: 10},
  codeBlock: {backgroundColor: '#0b0d10', borderColor: colors.border, borderWidth: 1, borderRadius: 12, overflow: 'hidden'},
  codeLanguage: {color: colors.secondary, fontSize: 12, fontFamily: 'monospace', paddingHorizontal: 12, paddingVertical: 7, backgroundColor: colors.panel},
  code: {fontFamily: 'monospace', color: '#d7f7ef', fontSize: 14, lineHeight: 20, padding: 12},
  card: {gap: 5, backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 13},
  label: {color: colors.accent, fontWeight: '700', fontSize: 15},
  added: {backgroundColor: '#17352b', color: '#b1f2d3', fontFamily: 'monospace'},
  removed: {backgroundColor: '#382226', color: colors.danger, fontFamily: 'monospace'},
  tool: {borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: 10},
  buttons: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8},
  composer: {gap: 8, borderRadius: 22,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, padding: 6},
  composerTop: {flexDirection: 'row', alignItems: 'center', gap: 8},
  addButton: {width: 44, height: 44, borderRadius: 22, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center'},
  addText: {color: colors.text, fontSize: 26},
  modeSwitch: {flexDirection: 'row', backgroundColor: colors.bg, borderRadius: 16, padding: 2},
  modeChip: {minHeight: 36, paddingHorizontal: 12, borderRadius: 14, justifyContent: 'center', backgroundColor: colors.accent},
  mode: {minHeight: 36, paddingHorizontal: 12, borderRadius: 14, justifyContent: 'center'},
  modeActive: {backgroundColor: colors.accent}, modeText: {color: colors.secondary, fontSize: 12, fontWeight: '700'}, modeTextActive: {color: '#0D1117', fontSize: 12, fontWeight: '700'},
  attachments: {gap: 6}, attachment: {flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.bg, borderRadius: 12, padding: 7},
  thumb: {width: 42, height: 42, borderRadius: 8}, fileGlyph: {width: 42, height: 42, textAlign: 'center', textAlignVertical: 'center', color: colors.accent, fontSize: 22},
  attachmentMeta: {flex: 1}, attachmentName: {color: colors.text, fontSize: 12, fontWeight: '600'}, attachmentSize: {color: colors.secondary, fontSize: 11}, remove: {color: colors.secondary, fontSize: 22, paddingHorizontal: 8},
  input: {width: '100%', minHeight: 48, maxHeight: 108, paddingHorizontal: 11, paddingVertical: 12,
    color: colors.text, fontSize: 16, lineHeight: 23, textAlignVertical: 'center'},
});
