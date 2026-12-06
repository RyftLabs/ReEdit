import { createContext, useContext } from 'react'

/** Lets the media and inspector panels dismiss themselves on small screens. */
export const PanelCloseContext = createContext<() => void>(() => undefined)

export const usePanelClose = () => useContext(PanelCloseContext)
