import React from 'react';
import {Pressable, StyleSheet, Text, TextInput, View} from 'react-native';

export const colors = {
  bg: '#101113', panel: '#1b1d21', raised: '#24262b', border: '#373941',
  text: '#f5f5f6', secondary: '#b4b5bf', accent: '#b5a5ff', danger: '#ffaca8',
};

export type Message = {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'approval';
  content: string;
  requestId?: string;
  decision?: string;
};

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
      {message.role === 'user' ? <Text selectable style={ui.text}>{message.content}</Text> :
        message.content.split(/```/).map((part, index) => (
          <Text key={index} selectable style={[ui.text, index % 2 === 1 && styles.code]}>
            {index % 2 === 1 ? part.replace(/^[\w-]*\n/, '').trimEnd() : part}
          </Text>
        ))}
    </View>
  );
}

export function PromptInput({draft, onChange, onSend, onStop, busy, disabled, canStop}: {
  draft: string; onChange: (value: string) => void; onSend: () => void; onStop: () => void;
  busy: boolean; disabled: boolean; canStop: boolean;
}) {
  return (
    <View style={styles.composer}>
      <TextInput accessibilityLabel="Prompt untuk jcode" multiline value={draft} onChangeText={onChange}
        placeholder="Kirim pesan ke jcode…" placeholderTextColor={colors.secondary} style={styles.input} />
      <Action label={busy ? 'Stop' : 'Kirim'} primary onPress={busy ? onStop : onSend}
        disabled={busy ? !canStop : disabled || !draft.trim()} />
    </View>
  );
}

const styles = StyleSheet.create({
  primary: {backgroundColor: colors.accent},
  primaryText: {color: '#17112a'},
  disabled: {opacity: 0.45},
  user: {alignSelf: 'flex-end', maxWidth: '88%', backgroundColor: colors.raised, padding: 13, borderRadius: 18},
  assistant: {gap: 8, alignSelf: 'stretch', paddingVertical: 4},
  code: {fontFamily: 'monospace', backgroundColor: colors.panel, padding: 12, borderRadius: 10},
  card: {gap: 5, backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 13},
  label: {color: colors.accent, fontWeight: '700', fontSize: 15},
  added: {backgroundColor: '#17352b', color: '#b1f2d3', fontFamily: 'monospace'},
  removed: {backgroundColor: '#382226', color: colors.danger, fontFamily: 'monospace'},
  tool: {borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: 10},
  buttons: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8},
  composer: {flexDirection: 'row', gap: 8, alignItems: 'flex-end', borderRadius: 22,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, padding: 6},
  input: {flex: 1, minHeight: 48, maxHeight: 120, paddingHorizontal: 11, paddingVertical: 12,
    color: colors.text, fontSize: 16, lineHeight: 23, textAlignVertical: 'center'},
});
