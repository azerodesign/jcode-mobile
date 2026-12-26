import React, {useEffect, useState} from 'react';
import {Image, Pressable, StyleSheet, Text, TextInput, View} from 'react-native';
import Markdown from 'react-native-markdown-display';
import Animated, {FadeInDown, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming} from 'react-native-reanimated';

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
      {message.role === 'user'
        ? <Text selectable style={ui.text}>{message.content}</Text>
        : <Markdown style={markdownStyles}>{message.content}</Markdown>}
    </View>
  );
}

export function PromptInput({draft, onChange, onSend, onStop, busy, disabled, canStop, attachments = [], onAdd, onRemove, agentMode, onMode, reduceMotion = false}: {
  draft: string; onChange: (value: string) => void; onSend: () => void; onStop: () => void;
  busy: boolean; disabled: boolean; canStop: boolean; attachments?: DraftAttachment[];
  onAdd?: () => void; onRemove?: (uri: string) => void; agentMode?: 'plan' | 'execute'; onMode?: () => void; reduceMotion?: boolean;
}) {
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
      {attachments.length > 0 && <View style={styles.attachments}>
        {attachments.map((item, index) => (
          <Animated.View key={item.uri} style={styles.attachment}
            entering={reduceMotion ? undefined : FadeInDown.duration(150)
              .delay(Math.min(index, 3) * 30).reduceMotion(ReduceMotion.System)}>
            {item.type.startsWith('image/')
              ? <Image source={{uri: item.uri}} style={styles.thumb} />
              : <Text style={styles.fileGlyph}>▣</Text>}
            <View style={styles.attachmentMeta}>
              <Text numberOfLines={1} style={styles.attachmentName}>{item.name}</Text>
              <Text style={styles.attachmentSize}>{item.status || `${Math.ceil(item.size / 1024)} KB`}</Text>
            </View>
            <IconAction label={`Hapus ${item.name}`} icon="×" onPress={() => onRemove?.(item.uri)} />
          </Animated.View>
        ))}
      </View>}
      <View style={styles.composerRow}>
        {onAdd && <IconAction label="Tambah lampiran" icon="+" disabled={busy} onPress={onAdd} />}
        {onMode && <Pressable accessibilityRole="button"
          accessibilityLabel={`Pilih mode, saat ini ${agentMode === 'plan' ? 'Plan' : 'Execute'}`}
          disabled={busy} onPress={onMode} style={styles.modeButton}>
          <Text numberOfLines={1} style={styles.modeChip}>
            {agentMode === 'plan' ? 'Plan' : 'Exec'} ⌄
          </Text>
        </Pressable>}
        <Animated.View style={[styles.inputWrapper, animatedInput]}>
          <TextInput accessibilityLabel="Prompt untuk jcode" multiline value={draft} onChangeText={onChange}
            onContentSizeChange={event => {
              setInputHeight(Math.max(48, Math.min(112, Math.ceil(event.nativeEvent.contentSize.height))));
            }}
            scrollEnabled={inputHeight >= 112}
            placeholder="Kirim pesan ke jcode…" placeholderTextColor={colors.secondary} style={styles.input} />
        </Animated.View>
        <IconAction label={busy ? 'Stop' : 'Kirim'} icon={busy ? '■' : '↑'} primary onPress={busy ? onStop : onSend}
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
  icon: {fontSize: 24, lineHeight: 30, color: colors.text, textAlign: 'center', fontWeight: '700'},
  iconDisabled: {color: colors.secondary},
  primary: {backgroundColor: colors.accent},
  primaryText: {color: '#0D1117'},
  disabled: {opacity: 0.45},
  user: {alignSelf: 'flex-end', maxWidth: '88%', backgroundColor: colors.raised, padding: 13, borderRadius: 18},
  assistant: {gap: 8, alignSelf: 'stretch', paddingVertical: 4},
  card: {gap: 5, backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 13},
  label: {color: colors.accent, fontWeight: '700', fontSize: 15},
  added: {backgroundColor: '#17352b', color: '#b1f2d3', fontFamily: 'monospace'},
  removed: {backgroundColor: '#382226', color: colors.danger, fontFamily: 'monospace'},
  tool: {borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: 10},
  buttons: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8},
  composer: {gap: 8, borderRadius: 22,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, padding: 6},
  composerRow: {flexDirection: 'row', alignItems: 'flex-end', gap: 4},
  modeButton: {minHeight: 48, minWidth: 48, justifyContent: 'center'},
  modeChip: {paddingHorizontal: 7, paddingVertical: 5, borderRadius: 10,
    backgroundColor: colors.raised, color: colors.text, fontSize: 12, fontWeight: '700'},
  inputWrapper: {flex: 1, minWidth: 0},
  attachments: {gap: 6}, attachment: {flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.bg, borderRadius: 12, padding: 7},
  thumb: {width: 42, height: 42, borderRadius: 8}, fileGlyph: {width: 42, height: 42, textAlign: 'center', textAlignVertical: 'center', color: colors.accent, fontSize: 22},
  attachmentMeta: {flex: 1}, attachmentName: {color: colors.text, fontSize: 12, fontWeight: '600'}, attachmentSize: {color: colors.secondary, fontSize: 11},
  input: {flex: 1, paddingHorizontal: 6, paddingVertical: 12,
    color: colors.text, fontSize: 16, lineHeight: 22, textAlignVertical: 'top'},
});
