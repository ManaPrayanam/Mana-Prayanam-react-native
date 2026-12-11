import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '@/api/client';
import { applyCoupon, listCoupons, type Coupon, type CouponPrice } from '@/api/rides';
import { useSession } from '@/auth/session';
import { color } from '@/theme/brand';

export type AppliedCoupon = Coupon & { prices: { bike: CouponPrice; auto: CouponPrice } };

const C = {
  ink: '#16241B',
  muted: '#5E6B62',
  line: '#E5E2D6',
  green: '#12803D',
  greenTint: color.tint,
  goldTint: color.amberTint,
  goldInk: '#6B4600',
  danger: '#9F3030',
};

type Props = {
  visible: boolean;
  quoteId: string;
  vehicle: 'bike' | 'auto';
  appliedCode: string | null;
  onClose: () => void;
  onApplied: (coupon: AppliedCoupon) => void;
};

function savesText(price: CouponPrice | undefined, vehicle: 'bike' | 'auto') {
  if (!price) return '';
  const name = vehicle === 'bike' ? 'Bike' : 'Auto';
  return price.ok ? `Saves ₹${price.discountInr} on ${name}` : price.reason;
}

export function CouponSheet({ visible, quoteId, vehicle, appliedCode, onClose, onApplied }: Props) {
  const insets = useSafeAreaInsets();
  const { authenticated } = useSession();
  const [code, setCode] = useState('');
  const [list, setList] = useState<Coupon[] | null>(null);
  const [listError, setListError] = useState('');
  const [applying, setApplying] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    void authenticated((token) => listCoupons(token, quoteId))
      .then((rows) => { if (alive) { setList(rows); setListError(''); } })
      .catch((err) => { if (alive) setListError(errorMessage(err)); });
    return () => { alive = false; };
  }, [visible, quoteId, authenticated]);

  async function apply(raw: string) {
    const next = raw.trim().toUpperCase();
    if (!next) { setError('Enter a coupon code.'); return; }
    setApplying(next);
    setError('');
    try {
      const coupon = await authenticated((token) => applyCoupon(token, next, quoteId, vehicle));
      setCode('');
      onApplied(coupon);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setApplying(null);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close coupons" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.inner}>
            <View style={styles.handle} />
            <View style={styles.head}>
              <Text style={styles.title} accessibilityRole="header">Apply coupon</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={styles.close}>
                <Ionicons name="close" size={22} color={C.ink} />
              </Pressable>
            </View>

            <View style={[styles.inputRow, !!error && styles.inputRowError]}>
              <Ionicons name="pricetag-outline" size={18} color={C.muted} />
              <TextInput
                value={code}
                onChangeText={(v) => { setCode(v.toUpperCase().replace(/[^A-Z0-9_-]/g, '')); setError(''); }}
                placeholder="Enter coupon code"
                placeholderTextColor="#8A938C"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={32}
                returnKeyType="done"
                onSubmitEditing={() => { void apply(code); }}
                style={styles.input}
                accessibilityLabel="Coupon code"
              />
              <Pressable
                accessibilityRole="button"
                disabled={!code || applying !== null}
                onPress={() => { void apply(code); }}
                style={({ pressed }) => [styles.applyBtn, (!code || applying !== null) && styles.applyOff, pressed && styles.dim]}
              >
                {applying === code.trim().toUpperCase() && code ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.applyText}>Apply</Text>
                )}
              </Pressable>
            </View>
            {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}

            <Text style={styles.section}>Available coupons</Text>
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
              {list === null && !listError ? <ActivityIndicator color={C.green} style={styles.loader} /> : null}
              {listError ? <Text style={styles.error}>{listError}</Text> : null}
              {list && list.length === 0 ? (
                <Text style={styles.empty}>No coupons available right now.</Text>
              ) : null}
              {list?.map((c) => {
                const price = c.prices?.[vehicle];
                const usable = price ? price.ok : true;
                const isApplied = appliedCode === c.code;
                return (
                  <View key={c.code} style={[styles.card, !usable && styles.cardOff]}>
                    <View style={styles.cardTop}>
                      <View style={styles.codeBadge}>
                        <Text style={styles.codeText}>{c.code}</Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Apply ${c.code}`}
                        disabled={!usable || isApplied || applying !== null}
                        onPress={() => { void apply(c.code); }}
                        style={({ pressed }) => [styles.cardApply, pressed && styles.dim]}
                        hitSlop={6}
                      >
                        {applying === c.code ? (
                          <ActivityIndicator size="small" color={C.green} />
                        ) : (
                          <Text style={[styles.cardApplyText, (!usable || isApplied) && styles.cardApplyOff]}>
                            {isApplied ? 'Applied' : 'Apply'}
                          </Text>
                        )}
                      </Pressable>
                    </View>
                    <Text style={styles.cardTitle}>{c.title}</Text>
                    {c.description ? <Text style={styles.cardDesc}>{c.description}</Text> : null}
                    {price ? (
                      <Text style={[styles.cardSaves, !price.ok && styles.cardReason]}>
                        {savesText(price, vehicle)}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(22,36,27,0.45)' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 8,
    maxHeight: '85%',
  },
  inner: { width: '100%', maxWidth: 560, alignSelf: 'center', flexShrink: 1 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.line, marginBottom: 10 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  title: { color: C.ink, fontSize: 20, fontWeight: '800' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingLeft: 14,
    paddingRight: 6,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: '#F7F8F5',
  },
  inputRowError: { borderColor: C.danger },
  input: { flex: 1, minWidth: 0, color: C.ink, fontSize: 16, fontWeight: '700', letterSpacing: 0.6, paddingVertical: 10 },
  applyBtn: { height: 40, minWidth: 72, paddingHorizontal: 14, borderRadius: 10, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' },
  applyOff: { opacity: 0.45 },
  applyText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  error: { color: C.danger, fontSize: 13, fontWeight: '600', marginTop: 8 },
  section: { color: C.muted, fontSize: 13, fontWeight: '700', marginTop: 18, marginBottom: 8 },
  list: { flexGrow: 0 },
  listContent: { gap: 10, paddingBottom: 4 },
  loader: { marginVertical: 16 },
  empty: { color: C.muted, fontSize: 14, paddingVertical: 12 },
  card: { borderRadius: 16, borderWidth: 1.5, borderColor: C.line, padding: 14, gap: 4, backgroundColor: '#FFFFFF' },
  cardOff: { backgroundColor: '#FAFAF8' },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  codeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: color.amber,
    backgroundColor: C.goldTint,
  },
  codeText: { color: C.goldInk, fontSize: 13, fontWeight: '800', letterSpacing: 0.8 },
  cardApply: { minWidth: 44, minHeight: 36, alignItems: 'flex-end', justifyContent: 'center' },
  cardApplyText: { color: C.green, fontSize: 14, fontWeight: '800' },
  cardApplyOff: { color: '#9AA39C' },
  cardTitle: { color: C.ink, fontSize: 15, fontWeight: '800' },
  cardDesc: { color: C.muted, fontSize: 13 },
  cardSaves: { color: C.green, fontSize: 13, fontWeight: '700', marginTop: 2 },
  cardReason: { color: C.muted, fontWeight: '600' },
  dim: { opacity: 0.75 },
});
