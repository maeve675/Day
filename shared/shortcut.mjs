export const DEFAULT_SHORTCUT = 'Ctrl+Shift+D'

export function validShortcut(value) {
  return value === '' || (typeof value === 'string' &&
    /^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:Super\+)?(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4]))$/.test(value) &&
    /^(?:Ctrl|Alt|Super)\+|^Shift\+Super\+/.test(value))
}

