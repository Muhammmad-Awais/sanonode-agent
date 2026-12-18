import React, { createContext, useContext, useMemo, useState } from 'react'

const ChromeContext = createContext({ chromeHidden: false, setChromeHidden: () => {} })

/**
 * A child route can ask the app chrome (sidebar, top bar, footer) to hide by
 * rendering <ChromeHidden/>. The provider lives in the layout so every route
 * under it can reach it — no prop drilling through the router.
 */
export function ChromeProvider({ children }) {
  const [chromeHidden, setChromeHidden] = useState(false)
  const value = useMemo(() => ({ chromeHidden, setChromeHidden }), [chromeHidden])
  return <ChromeContext.Provider value={value}>{children}</ChromeContext.Provider>
}

export function useChromeHidden() {
  return useContext(ChromeContext).chromeHidden
}

/** Render anywhere inside the provider to hide the app chrome for the current route. */
export function ChromeHidden() {
  const { setChromeHidden } = useContext(ChromeContext)
  React.useEffect(() => {
    setChromeHidden(true)
    return () => setChromeHidden(false)
  }, [setChromeHidden])
  return null
}

export default ChromeProvider