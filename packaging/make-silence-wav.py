#!/usr/bin/env python3
"""Write one second of silence as a 16 kHz mono wav, for smoke-testing whisper-cli.

Usage: make-silence-wav.py /tmp/silence.wav
"""

import struct
import sys
import wave


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else '/tmp/silence.wav'
    with wave.open(target, 'wb') as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(16000)
        handle.writeframes(b''.join(struct.pack('<h', 0) for _ in range(16000)))
    print('wrote %s' % target)
    return 0


if __name__ == '__main__':
    sys.exit(main())
