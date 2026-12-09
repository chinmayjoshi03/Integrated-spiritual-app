import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { AuthShell, authStyles } from '@/components/auth-shell';
import { ActionButton, Field } from '@/components/karma-ui';
import { useSession } from '@/context/auth-context';
import { apiResendOtp } from '@/services/api';

export default function Otp() {
  const params = useLocalSearchParams<{ email?: string | string[] }>();
  const { verifyOtp } = useSession();

  const [email, setEmail] = useState(Array.isArray(params.email) ? params.email[0] : params.email ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);

  const submit = async () => {
    setError('');
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) return setError('Enter the email address you used to create your account.');
    if (!code || code.length < 4) return setError('Please enter the verification code.');

    setLoading(true);
    const { error: err, signedIn } = await verifyOtp(normalizedEmail, code.trim());
    setLoading(false);

    if (err) return setError(err);
    if (signedIn) return router.replace('/');
    router.replace({ pathname: '/sign-in', params: { verified: '1', email: normalizedEmail } } as any);
  };

  const resend = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError('Enter the email address you used to create your account first.');
      return;
    }
    setResending(true);
    setResent(false);
    setError('');
    const { error: resendError } = await apiResendOtp(normalizedEmail);
    setResending(false);
    if (resendError) setError(resendError);
    else setResent(true);
  };

  return (
    <AuthShell
      title="Verify your email"
      subtitle={email.trim()
        ? `We sent a code to ${email.trim()}. Enter it below to complete registration.`
        : 'Enter the email address you used to create your account. We’ll send a code to that address.'}
    >
      <View style={authStyles.form}>
        {error ? <Text style={authStyles.error}>{error}</Text> : null}
        {resent ? <Text style={authStyles.link}>Code resent — check your inbox.</Text> : null}

        <Field
          label="Email address"
          placeholder="you@example.com"
          value={email}
          onChangeText={(value) => {
            setEmail(value);
            setResent(false);
            setError('');
          }}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          editable={!loading && !resending}
        />

        <Field
          label="Verification code"
          placeholder="Enter the code from your email"
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          maxLength={6}
        />

        <ActionButton
          label={loading ? 'Verifying…' : 'Verify & sign in'}
          onPress={submit}
          disabled={loading}
        />
        {loading ? <ActivityIndicator /> : null}

        <View style={authStyles.row}>
          <Text style={authStyles.plain}>Didn’t receive it?</Text>
          <Pressable onPress={resend} disabled={resending}>
            <Text style={authStyles.link}>{resending ? 'Resending…' : 'Resend code'}</Text>
          </Pressable>
        </View>
        <View style={authStyles.row}>
          <Text style={authStyles.plain}>Want to return?</Text>
          <Pressable onPress={() => router.replace('/sign-in')}>
            <Text style={authStyles.link}>Back to sign in</Text>
          </Pressable>
          <Text style={authStyles.plain}>or</Text>
          <Pressable onPress={() => router.replace('/sign-up')}>
            <Text style={authStyles.link}>Create account</Text>
          </Pressable>
        </View>
      </View>
    </AuthShell>
  );
}
