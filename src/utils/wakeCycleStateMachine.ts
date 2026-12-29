import {ConversationMode} from '../types';

/**
 * Pure state machine enforcing the strict single-command owner wake cycle:
 *
 *   INACTIVE ('idle_sleep')
 *     --(Owner says "Jarvis" alone)--> ACTIVE ('awaiting_command', 15s window)
 *         --(Owner speaks command)--> ACTIVE ('executing_command')
 *             --(Command & reply finished)--> INACTIVE ('idle_sleep')
 *         --(15s timeout / silence)--> INACTIVE ('idle_sleep')
 *     --(Owner says "Jarvis <command>")--> ACTIVE ('executing_command')
 *         --(Command & reply finished)--> INACTIVE ('idle_sleep')
 *
 * Any speech without "Jarvis" while INACTIVE is ignored, and any unverified
 * speaker (when Owner Voice Lock is active) is rejected in every phase.
 */

export const WAKE_COMMAND_WINDOW_SECONDS = 15;
export const WAKE_COMMAND_WINDOW_MS = WAKE_COMMAND_WINDOW_SECONDS * 1000;

export type WakeCyclePhase =
  | 'idle_sleep'
  | 'awaiting_command'
  | 'executing_command';

export interface WakeCycleState {
  mode: ConversationMode;
  phase: WakeCyclePhase;
}

export type WakeCycleEvent =
  | {type: 'WAKE_ONLY'; ownerVerified: boolean}
  | {type: 'WAKE_WITH_COMMAND'; ownerVerified: boolean}
  | {
      type: 'SPEECH_WITHOUT_WAKE';
      ownerVerified: boolean;
      directNoWake?: boolean;
    }
  | {type: 'WAKE_ACK_FINISHED'}
  | {type: 'COMMAND_WORK_FINISHED'; keepAwakeForFollowUp?: boolean}
  | {type: 'AWAITING_COMMAND_TIMEOUT'}
  | {type: 'EXPLICIT_SLEEP'};

export interface WakeCycleTransition {
  state: WakeCycleState;
  acceptCommand: boolean;
  speakWakeAck: boolean;
  armCommandWindow: boolean;
  enterSleepNow: boolean;
  playSleepCue: boolean;
  rejectedReason?: 'stranger_voice' | 'not_awake' | 'busy_executing';
}

export function createInitialWakeCycleState(): WakeCycleState {
  return {
    mode: 'sleep',
    phase: 'idle_sleep',
  };
}

export function transitionWakeCycle(
  current: WakeCycleState,
  event: WakeCycleEvent
): WakeCycleTransition {
  const noop = (
    rejectedReason?: WakeCycleTransition['rejectedReason']
  ): WakeCycleTransition => ({
    state: current,
    acceptCommand: false,
    speakWakeAck: false,
    armCommandWindow: false,
    enterSleepNow: false,
    playSleepCue: false,
    rejectedReason,
  });

  switch (event.type) {
    case 'WAKE_ONLY': {
      if (!event.ownerVerified) {
        return noop('stranger_voice');
      }
      return {
        state: {mode: 'active', phase: 'awaiting_command'},
        acceptCommand: false,
        speakWakeAck: true,
        armCommandWindow: true,
        enterSleepNow: false,
        playSleepCue: false,
      };
    }

    case 'WAKE_WITH_COMMAND': {
      if (!event.ownerVerified) {
        return noop('stranger_voice');
      }
      return {
        state: {mode: 'active', phase: 'executing_command'},
        acceptCommand: true,
        speakWakeAck: false,
        armCommandWindow: false,
        enterSleepNow: false,
        playSleepCue: false,
      };
    }

    case 'SPEECH_WITHOUT_WAKE': {
      if (current.phase === 'executing_command') {
        return noop('busy_executing');
      }
      if (current.phase === 'idle_sleep' && !event.directNoWake) {
        return noop('not_awake');
      }
      if (!event.ownerVerified) {
        return noop('stranger_voice');
      }
      return {
        state: {mode: 'active', phase: 'executing_command'},
        acceptCommand: true,
        speakWakeAck: false,
        armCommandWindow: false,
        enterSleepNow: false,
        playSleepCue: false,
      };
    }

    case 'WAKE_ACK_FINISHED': {
      if (current.phase === 'awaiting_command') {
        return {
          state: {mode: 'active', phase: 'awaiting_command'},
          acceptCommand: false,
          speakWakeAck: false,
          armCommandWindow: true,
          enterSleepNow: false,
          playSleepCue: false,
        };
      }
      return noop();
    }

    case 'COMMAND_WORK_FINISHED': {
      if (current.phase === 'executing_command') {
        // Multi-command follow-up mode: keep Jarvis Active with a fresh command window
        // so the owner can issue multiple commands back-to-back without repeating "Jarvis"!
        if (event.keepAwakeForFollowUp) {
          return {
            state: {mode: 'active', phase: 'awaiting_command'},
            acceptCommand: false,
            speakWakeAck: false,
            armCommandWindow: true,
            enterSleepNow: false,
            playSleepCue: false,
          };
        }
        return {
          state: {mode: 'sleep', phase: 'idle_sleep'},
          acceptCommand: false,
          speakWakeAck: false,
          armCommandWindow: false,
          enterSleepNow: true,
          playSleepCue: true,
        };
      }
      return noop();
    }

    case 'AWAITING_COMMAND_TIMEOUT':
    case 'EXPLICIT_SLEEP': {
      return {
        state: {mode: 'sleep', phase: 'idle_sleep'},
        acceptCommand: false,
        speakWakeAck: false,
        armCommandWindow: false,
        enterSleepNow: true,
        playSleepCue: true,
      };
    }
  }
}
