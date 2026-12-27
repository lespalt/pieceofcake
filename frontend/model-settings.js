// Tracks unsaved model choices and filters reasoning and image settings using server capabilities.
export function modelSettings(saved) {
  const tasks = Object.keys(saved.models)
  let catalog, values
  const capabilities = { ...saved.capabilities }

  function reset(defaults = false) {
    values = {
      models: { ...(defaults ? saved.defaults : saved.models) },
      efforts: { ...(defaults ? saved.defaultEfforts : saved.efforts) },
      quality: defaults ? saved.defaultQuality : saved.quality
    }
  }
  reset()

  function refresh(options) {
    catalog = options
    Object.assign(capabilities, options.capabilities)
  }

  function choices(task) {
    const kind = task === 'cover' ? 'cover' : 'text'
    const available = (catalog?.[kind] ?? []).filter(id => {
      const cap = capabilities[id]
      return cap?.kind === kind && (task !== 'photo' || cap.vision)
    })
    // Keep an existing selection visible even if it is missing from a
    // refreshed list. Never silently substitute a different model.
    const current = values.models[task]
    return {
      ids: available.includes(current) ? available : [current, ...available],
      missing: !!catalog && !available.includes(current)
    }
  }

  function levels(task) {
    const cap = capabilities[values.models[task]]
    return (task === 'cover' ? cap?.qualities : cap?.efforts) ?? []
  }

  function choose(task, id) {
    values.models[task] = id
    const cover = task === 'cover'
    const allowed = levels(task)
    const previous = cover ? values.quality : values.efforts[task]
    const fallback = cover ? saved.defaultQuality : saved.defaultEfforts[task]
    const value = [previous, fallback, 'medium', allowed[0]].find(level => allowed.includes(level))
    if (cover) values.quality = value ?? ''
    else if (value) values.efforts[task] = value
    else delete values.efforts[task]
  }

  function changed() {
    return saved.quality !== values.quality || tasks.some(task =>
      saved.models[task] !== values.models[task] || saved.efforts[task] !== values.efforts[task])
  }

  return { tasks, choices, levels, choose, refresh, reset, changed, get values() { return values } }
}
