import { createContext } from 'react'

export const AuthContext = createContext(null)

/** sessionStorage flag set when the server reports the session has expired. */
export const SESSION_EXPIRED_KEY = 'auth:session-expired'
