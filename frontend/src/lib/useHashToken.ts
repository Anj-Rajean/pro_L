import { useEffect, useState } from 'react'

import { clearHash, readTokenFromHash } from './forms'

export function useHashToken(): string | null {
  const [token] = useState(readTokenFromHash)
  useEffect(() => {
    clearHash()
  }, [])
  return token
}
