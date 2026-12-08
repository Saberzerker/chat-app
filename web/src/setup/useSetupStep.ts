import { useState } from 'react'
import type { Me } from '../session/session'
import type { SetupStep } from './Setup'
import { shouldShowSetup } from './setupState'

/**
 * Whether setup shows is decided once, when the profile and chat list first arrive. After that only the person's own
 * choices move it on: a first chat appearing while they type (someone writes to them) must not close the form.
 */
export function useSetupStep(ready: { me: Me; chatCount: number } | null) {
  const [step, setStep] = useState<SetupStep | 'done' | undefined>()
  if (ready && step === undefined) setStep(shouldShowSetup(ready.me, ready.chatCount) ? 'profile' : 'done')
  return [step ?? 'done', setStep] as const
}
