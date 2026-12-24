--[[
Pandoc filter for course documents. A single sequence numbers blocks, figures, and equations.
The index pass collects reference labels. The render pass resolves local and cross-lecture
references, emits LaTeX or HTML, and records the HTML table of contents, labels, and TikZ figures.

Metadata provided by pipeline/build.py:
  notes_mode   index | render
  notes_out    path for the index or HTML sidecar
  notes_index  path to the shared label index used in render mode
  notes_config path to pipeline/templates/courses.json
  week_id      document filename without its extension
  kind         notes | theory | program | prep | legal | extra
  site_url     optional base URL for cross-lecture links in PDFs
]]

local stringify = pandoc.utils.stringify

-- Keep inline math delimited for KaTeX in headings, reference text, and search data.
local function text_with_math(inlines)
  local out = {}
  for _, il in ipairs(inlines) do
    if il.t == 'Math' then
      table.insert(out, '$' .. il.text .. '$')
    else
      table.insert(out, stringify(il))
    end
  end
  return table.concat(out)
end

local BLOCKS = {
  definition  = { name = 'Определение', prefix = 'def',  style = 'definition' },
  axiom       = { name = 'Аксиома',     prefix = 'ax',   style = 'definition' },
  theorem     = { name = 'Теорема',     prefix = 'thm',  style = 'theorem' },
  lemma       = { name = 'Лемма',       prefix = 'lem',  style = 'theorem' },
  proposition = { name = 'Утверждение', prefix = 'prop', style = 'theorem' },
  corollary   = { name = 'Следствие',   prefix = 'cor',  style = 'theorem' },
  example     = { name = 'Пример',      prefix = 'ex',   style = 'example' },
  remark      = { name = 'Замечание',   prefix = 'rem',  style = 'remark' },
  problem     = { name = 'Задача',      prefix = 'prob', style = 'problem' },
}

local TAGS = {
  ['корнер-кейс']         = 'corner-case',
  ['подводный камень']    = 'pitfall',
  ['частое заблуждение']  = 'misconception',
  ['соглашение курса']    = 'convention',
  ['напоминание']         = 'reminder',
}

local MONTHS = { 'января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля',
  'августа', 'сентября', 'октября', 'ноября', 'декабря' }

local FORMAT_LATEX = FORMAT:match('latex') ~= nil
local FORMAT_HTML = FORMAT:match('html') ~= nil

-- Code block attributes that only pipeline/check_c_cpp.py reads (context/markup.md, section 9).
local C_CHECK_ATTRIBUTES = { 'fragment', 'nocompile', 'warns', 'std' }

local errors = {}
local function err(msg)
  table.insert(errors, msg)
  io.stderr:write('[notes.lua] ERROR: ' .. msg .. '\n')
end

local function read_json(path)
  local f = io.open(path, 'r')
  if not f then return nil end
  local s = f:read('a')
  f:close()
  return pandoc.json.decode(s, false)
end

local function write_json(path, value)
  local f = assert(io.open(path, 'w'))
  f:write(pandoc.json.encode(value))
  f:close()
end

local function meta_str(meta, key)
  local v = meta[key]
  if v == nil then return nil end
  return stringify(v)
end

local function block_type(div)
  for _, cls in ipairs(div.classes) do
    if BLOCKS[cls] then return cls end
  end
  return nil
end

local function has_class(el, cls)
  for _, c in ipairs(el.classes or {}) do
    if c == cls then return true end
  end
  return false
end

local function md_inlines(text)
  if text == nil or text == '' then return pandoc.Inlines {} end
  local doc = pandoc.read(text, 'markdown')
  if #doc.blocks == 0 then return pandoc.Inlines {} end
  return doc.blocks[1].content or pandoc.Inlines {}
end

local function writer_opts(fmt)
  if fmt:match('html') then return { html_math_method = 'katex' } end
  return {}
end

local function blocks_to(fmt, blocks)
  return (pandoc.write(pandoc.Pandoc(blocks), fmt, writer_opts(fmt)):gsub('%s+$', ''))
end

local function inlines_to(fmt, inlines)
  return blocks_to(fmt, { pandoc.Plain(inlines) })
end

local function wrap_raw(fmt, open, blocks, close)
  local content = pandoc.Blocks { pandoc.RawBlock(fmt, open) }
  content:extend(blocks)
  content:insert(pandoc.RawBlock(fmt, close))
  return pandoc.Div(content)
end

local function int_str(x)
  local n = tonumber(x)
  if n and n == math.floor(n) then return string.format('%d', n) end
  return tostring(x)
end

local function date_ru(iso)
  if not iso then return '' end
  local y, m, d = iso:match('^(%d+)-(%d+)-(%d+)$')
  if not y then return iso end
  return tostring(tonumber(d)) .. ' ' .. MONTHS[tonumber(m)] .. ' ' .. y
end

-- ---------------------------------------------------------------------------
-- Document state
-- ---------------------------------------------------------------------------

local S = {
  mode = 'render',
  kind = 'notes',          -- notes | theory | program | prep
  course = nil,
  lecture = nil,
  week_id = nil,
  site_url = nil,
  labels = {},
  label_order = {},
  index = {},               -- course -> label ID -> entry
  lectures_index = {},      -- course -> lecture list
  toc = {},
  figures = {},
}

-- Blocks, figures, and equations share a counter in document order.
local function new_counters()
  return { n = 0 }
end

-- Both passes use lecture.N numbering. Prep documents use N alone.
local function next_number(counters)
  counters.n = counters.n + 1
  if S.kind == 'prep' then return tostring(counters.n) end
  return tostring(S.lecture) .. '.' .. counters.n
end

local function is_numbered_div(div)
  return block_type(div) ~= nil and not has_class(div, 'unnumbered')
    and div.attributes['ref'] == nil
end

local function eq_label_at(inlines, i)
  -- Math(DisplayMath) [Space] Str("{#eq:...}")
  local el = inlines[i]
  if not (el and el.t == 'Math' and el.mathtype == 'DisplayMath') then return nil end
  local j = i + 1
  if inlines[j] and (inlines[j].t == 'Space' or inlines[j].t == 'SoftBreak') then j = j + 1 end
  local s = inlines[j]
  if s and s.t == 'Str' then
    local id = s.text:match('^{#(eq:[%w%-:_%.]+)}$')
    if id then return id, j end
  end
  return nil
end

local function header_parts(entry)
  local parts = {}
  if entry.tag and entry.tag ~= '' then table.insert(parts, entry.tag) end
  if entry.title and entry.title ~= '' then table.insert(parts, entry.title) end
  return parts
end

-- ---------------------------------------------------------------------------
-- Pass 1: collect labels
-- ---------------------------------------------------------------------------

local function record_label(id, entry)
  if id == nil or id == '' then return end
  if S.labels[id] then
    err('duplicate label ' .. id)
    return
  end
  entry.id = id
  S.labels[id] = entry
  table.insert(S.label_order, id)
end

local function collect(doc)
  local c = new_counters()
  doc:walk {
    traverse = 'topdown',
    Div = function(div)
      if is_numbered_div(div) then
        local t = block_type(div)
        local num = next_number(c)
        record_label(div.identifier, {
          type = t, name = BLOCKS[t].name, number = num,
          title = div.attributes['title'] or '',
          tag = div.attributes['tag'] or '',
        })
      end
    end,
    CodeBlock = function(cb)
      if has_class(cb, 'tikz') then
        local num = next_number(c)
        record_label(cb.identifier, {
          type = 'figure', name = 'Рис.', number = num,
          title = cb.attributes['caption'] or '',
        })
      end
    end,
    Inlines = function(inlines)
      for i = 1, #inlines do
        local id = eq_label_at(inlines, i)
        if id then
          local num = next_number(c)
          record_label(id, { type = 'equation', name = 'формула', number = num, title = '' })
        end
      end
    end,
    Header = function(h)
      if h.identifier:match('^sec:') then
        record_label(h.identifier, {
          type = 'section', name = 'раздел', number = '', title = text_with_math(h.content),
        })
      end
    end,
  }
end


local function lookup(id)
  local local_entry = S.labels[id]
  if local_entry then return local_entry, true end
  local course_index = S.index[S.course or ''] or {}
  local e = course_index[id]
  if e then
    return e, (S.kind == 'notes' and e.week_id == S.week_id)
  end
  return nil
end

-- Reconstruct inline math from text_with_math output.
local function inlines_from_text(text)
  local out = pandoc.Inlines {}
  local pos = 1
  while pos <= #text do
    local s, e, tex = text:find('%$([^$]+)%$', pos)
    local plain = s and text:sub(pos, s - 1) or text:sub(pos)
    if #plain > 0 then out:extend(pandoc.Inlines(plain)) end
    if not s then break end
    out:insert(pandoc.Math('InlineMath', tex))
    pos = e + 1
  end
  return out
end

local function ref_text(entry, suppress, same_lecture)
  local text
  if entry.type == 'section' then
    text = '«' .. entry.title .. '»'
  elseif entry.type == 'equation' then
    text = '(' .. entry.number .. ')'
  elseif suppress then
    text = entry.number
  else
    text = entry.name .. '\u{00A0}' .. entry.number
  end
  if not same_lecture and entry.lecture then
    text = text .. ' (лекция\u{00A0}' .. int_str(entry.lecture) .. ')'
  end
  return text
end

local function ref_href(entry, same_lecture)
  if same_lecture then return '#' .. entry.id end
  if FORMAT_HTML then
    return '../' .. entry.week_id .. '/#' .. entry.id
  end
  if S.site_url then
    return S.site_url .. '/' .. S.course .. '/' .. entry.week_id .. '/#' .. entry.id
  end
  return nil
end

local function resolve_cite(cite)
  local out = pandoc.Inlines {}
  for k, c in ipairs(cite.citations) do
    local id = c.id
    local entry, same = lookup(id)
    if not entry then
      if S.mode == 'render' then err('unknown reference @' .. id) end
      out:insert(pandoc.Strong { pandoc.Str('??' .. id) })
    else
      local suppress = c.mode == 'SuppressAuthor'
      local text = ref_text(entry, suppress, same)
      local inl = pandoc.Inlines {}
      if c.prefix and #c.prefix > 0 then inl:extend(c.prefix); inl:insert(pandoc.Space()) end
      local href = ref_href(entry, same)
      local label = inlines_from_text(text)
      if href then
        inl:insert(pandoc.Link(label, href, '', { class = 'ref', ['data-ref'] = id }))
      else
        inl:insert(pandoc.Span(label, { class = 'ref', ['data-ref'] = id }))
      end
      if c.suffix and #c.suffix > 0 then inl:extend(c.suffix) end
      if k > 1 then out:insert(pandoc.Str(',')); out:insert(pandoc.Space()) end
      out:extend(inl)
    end
  end
  return out
end

-- ---------------------------------------------------------------------------
-- Pass 2: render
-- ---------------------------------------------------------------------------

-- A nonbreaking space keeps an em dash from starting a line.
local function fix_dashes(inlines)
  local changed = false
  for k = 2, #inlines do
    local nxt = inlines[k]
    if inlines[k - 1].t == 'Space' and nxt.t == 'Str' and nxt.text:sub(1, 3) == '—' then
      inlines[k - 1] = pandoc.Str('\u{00A0}')
      changed = true
    end
  end
  return changed
end

-- Resolve references while parsing headings and captions from attribute strings.
local function md_inlines_resolved(text)
  local inl = md_inlines(text):walk { Cite = resolve_cite }
  fix_dashes(inl)
  return inl
end

local function head_inlines(name, number, parts)
  local inl = pandoc.Inlines { pandoc.Str(name) }
  if number and number ~= '' then
    inl:insert(pandoc.Str('\u{00A0}' .. number))
  end
  if #parts > 0 then
    inl:insert(pandoc.Space())
    inl:insert(pandoc.Str('('))
    for i, p in ipairs(parts) do
      if i > 1 then inl:insert(pandoc.Str(';')); inl:insert(pandoc.Space()) end
      inl:extend(md_inlines_resolved(p))
    end
    inl:insert(pandoc.Str(')'))
  end
  return inl
end

local function render_box(div, t, number, parts, extra)
  local style = BLOCKS[t].style
  local tag_slug = TAGS[div.attributes['tag'] or ''] or ''
  local id = div.identifier
  local head = head_inlines(BLOCKS[t].name, number, parts)
  extra = extra or {}
  local body = pandoc.Blocks {}
  if extra.note then body:insert(pandoc.Para(extra.note)) end
  body:extend(div.content)
  if extra.closing then body:insert(pandoc.Para(extra.closing)) end

  if FORMAT_LATEX then
    local head_raw = pandoc.RawInline('latex', '\\nbhead{' .. inlines_to('latex', head) .. '}')
    local first = body[1]
    -- Start a new line for math so a long formula has the full width available.
    local starts_with_math = first and (first.t == 'Para' or first.t == 'Plain')
      and first.content[1] and first.content[1].t == 'Math'
    if first and (first.t == 'Para' or first.t == 'Plain') and not starts_with_math then
      local inl = pandoc.Inlines { head_raw }
      inl:extend(first.content)
      body[1] = pandoc.Para(inl)
    else
      body:insert(1, pandoc.Para { head_raw })
    end
    return wrap_raw('latex', string.format('\\begin{nbblock}{%s}{%s}{%s}', style, tag_slug, id), body,
      '\\end{nbblock}')
  end

  local classes = { 'nb', 'nb-' .. t, 'nb-style-' .. style }
  -- A list of pairs, not a map: a map's order is random, and the HTML would differ between builds.
  local attrs = { { 'data-type', t } }
  if number and number ~= '' then table.insert(attrs, { 'data-number', number }) end
  if tag_slug ~= '' then
    table.insert(classes, 'nb-tag-' .. tag_slug)
    table.insert(attrs, { 'data-tag', tag_slug })
  end
  if extra.ref then table.insert(attrs, { 'data-ref', extra.ref }) end
  return pandoc.Div({
    pandoc.Div({ pandoc.Plain { pandoc.Span(head, { class = 'nb-name' }) } }, { class = 'nb-head' }),
    pandoc.Div(body, { class = 'nb-body' }),
  }, pandoc.Attr(id, classes, attrs))
end

local function prefix_first_para(blocks, prefix_inlines)
  local first = blocks[1]
  if first and (first.t == 'Para' or first.t == 'Plain') then
    local inl = pandoc.Inlines {}
    inl:extend(prefix_inlines)
    inl:insert(pandoc.Space())
    inl:extend(first.content)
    blocks[1] = pandoc.Para(inl)
  else
    blocks:insert(1, pandoc.Para(prefix_inlines))
  end
  return blocks
end

-- Pandoc puts a blank line before \end{nbproof}, so amsthm would set the end mark on its own line,
-- which can move to the next page alone. \qedhere keeps the mark in the last paragraph or list item.
local function with_end_mark(content)
  local blocks = pandoc.Blocks(content)
  local last = blocks[#blocks]
  if not last then return blocks end
  if last.t == 'Para' or last.t == 'Plain' then
    local final = last.content[#last.content]
    if not (final and final.t == 'Math' and final.mathtype == 'DisplayMath') then
      last.content:insert(pandoc.RawInline('latex', '\\qedhere{}'))
      blocks[#blocks] = last
    end
  elseif last.t == 'BulletList' or last.t == 'OrderedList' then
    local items = last.content
    items[#items] = with_end_mark(items[#items])
    last.content = items
    blocks[#blocks] = last
  end
  return blocks
end

local function render_proof_like(div, name)
  local title = div.attributes['title']
  local label = name
  if title and title ~= '' then label = name .. ' ' .. title end
  if FORMAT_LATEX then
    -- Babel breaks hyperlinks in the proof environment's optional argument.
    local plain = md_inlines_resolved(label):walk { Link = function(l) return l.content end }
    return wrap_raw('latex', '\\begin{nbproof}{' .. inlines_to('latex', plain) .. '}', with_end_mark(div.content),
      '\\end{nbproof}')
  end
  local blocks = pandoc.Blocks(div.content)
  local is_proof = has_class(div, 'proof')
  -- The problem card supplies its own solution heading in HTML.
  if is_proof or (title and title ~= '') then
    local prefix = pandoc.Inlines { pandoc.Emph(md_inlines_resolved(label .. '.')) }
    prefix_first_para(blocks, prefix)
  end
  local cls = is_proof and 'nb-proof' or 'nb-solution'
  return pandoc.Div(blocks, { class = cls })
end

local function render_answers(div)
  if FORMAT_LATEX then
    return wrap_raw('latex', '\\begin{nbanswers}', div.content, '\\end{nbanswers}')
  end
  return wrap_raw('html', '<details class="nb-answers"><summary>Ответы</summary>', div.content, '</details>')
end

local function render_theory_block(div)
  local ref = div.attributes['ref']
  local entry = lookup(ref)
  if not entry then
    err('course theory: unknown reference ref=' .. ref)
    return div
  end
  local t = block_type(div) or entry.type
  if not BLOCKS[t] then t = entry.type end
  local parts = header_parts({ tag = entry.tag, title = div.attributes['title'] or entry.title })
  local note = pandoc.Inlines {}
  local status = div.attributes['status']
  -- Prep blocks link to their source lecture. Theory groups blocks by lecture in its headings.
  if S.kind ~= 'theory' then
    local href = ref_href(entry, false)
    local where = pandoc.Inlines { pandoc.Str('Лекция\u{00A0}' .. int_str(entry.lecture)) }
    if href then
      note:insert(pandoc.Link(where, href, '', { class = 'ref', ['data-ref'] = ref }))
    else
      note:extend(where)
    end
  end
  local extra = { ref = ref }
  -- The reader needs the statement first; how it was proved in the lecture closes the block.
  if status and status ~= '' then
    local first = pandoc.text.sub(status, 1, 1)
    local sentence = pandoc.text.upper(first) .. pandoc.text.sub(status, 2) .. '.'
    extra.closing = pandoc.Inlines { pandoc.Emph(md_inlines(sentence)) }
  end
  if #note > 0 then extra.note = pandoc.Inlines { pandoc.Emph(note) } end
  -- Keep the reg- prefix for saved links and the legacy /<course>/registry redirect.
  -- Add an index to later copies of a block so repeated references get unique HTML IDs.
  S.reg_seen = S.reg_seen or {}
  local n = (S.reg_seen[ref] or 0) + 1
  S.reg_seen[ref] = n
  div.identifier = 'reg-' .. ref .. (n > 1 and ('-' .. n) or '')
  if S.kind == 'theory' and t == 'definition' then
    if FORMAT_LATEX then
      -- Place the PDF destination at the start of the paragraph for external links to theory.pdf#reg-….
      local blocks = pandoc.Blocks(div.content)
      local anchor = pandoc.RawInline('latex', '\\hypertarget{' .. div.identifier .. '}{}')
      local first = blocks[1]
      if first and (first.t == 'Para' or first.t == 'Plain') then
        first.content:insert(1, anchor)
      else
        blocks:insert(1, pandoc.Plain { anchor })
      end
      return blocks
    end
    return pandoc.Div(div.content, pandoc.Attr(div.identifier, { 'nb-def' }, { { 'data-ref', ref } }))
  end
  div.attributes['tag'] = entry.tag
  return render_box(div, t, entry.number, parts, extra)
end


-- Punctuation that must stay on the line of the formula before it (whole UTF-8 characters, not bytes).
local GLUED_PUNCT = { '.', ',', ';', ':', '!', '?', ')', '»', '…' }

local function split_punctuation(text)
  local n = 0
  repeat
    local found = false
    for _, p in ipairs(GLUED_PUNCT) do
      if text:sub(n + 1, n + #p) == p then
        n = n + #p
        found = true
        break
      end
    end
  until not found
  if n == 0 then return nil end
  return text:sub(1, n), text:sub(n + 1)
end

-- On the site an inline formula is an inline block, and the browser may break the line between it and the comma
-- after it. The formula and the punctuation that follows it go into one unbreakable span (`.nobr` in prose.css).
local function glue_punctuation(inlines)
  local out = pandoc.Inlines {}
  local changed = false
  local i = 1
  while i <= #inlines do
    local cur, nxt = inlines[i], inlines[i + 1]
    local punct, rest
    if cur.t == 'Math' and cur.mathtype == 'InlineMath' and nxt and nxt.t == 'Str' then
      punct, rest = split_punctuation(nxt.text)
    end
    if punct then
      out:insert(pandoc.Span({ cur, pandoc.Str(punct) }, { class = 'nobr' }))
      if rest ~= '' then out:insert(pandoc.Str(rest)) end
      i = i + 2
      changed = true
    else
      out:insert(cur)
      i = i + 1
    end
  end
  if changed then return out end
end

local function render(doc)
  local c = new_counters()
  local tikz_jobs = {}
  doc = doc:walk {
    traverse = 'topdown',
    Div = function(div)
      if div.attributes['ref'] then
        return render_theory_block(div)
      end
      local t = block_type(div)
      if t then
        local number = ''
        if is_numbered_div(div) and S.kind ~= 'program' then number = next_number(c) end
        local tag = div.attributes['tag']
        local parts = header_parts({ tag = tag, title = div.attributes['title'] })
        if tag and tag ~= '' and not TAGS[tag] then
          err('unknown remark tag: ' .. tag)
        end
        return render_box(div, t, number, parts)
      end
      if has_class(div, 'proof') then return render_proof_like(div, 'Доказательство') end
      if has_class(div, 'solution') then return render_proof_like(div, 'Решение') end
      if has_class(div, 'answers') then return render_answers(div) end
    end,
    CodeBlock = function(cb)
      if not has_class(cb, 'tikz') then
        -- Attributes read by pipeline/check_c_cpp.py must not reach the HTML fragment, whose
        -- attribute whitelist (web/scripts/check-fragment.ts) rejects them.
        local stripped = false
        for _, name in ipairs(C_CHECK_ATTRIBUTES) do
          if cb.attributes[name] ~= nil then
            cb.attributes[name] = nil
            stripped = true
          end
        end
        return stripped and cb or nil
      end
      local number = next_number(c)
      local caption = md_inlines_resolved(cb.attributes['caption'] or '')
      local id = cb.identifier
      if FORMAT_LATEX then
        local cap = inlines_to('latex', caption)
        local anchor = id ~= '' and ('\\phantomsection\\label{' .. id .. '}') or ''
        return pandoc.RawBlock('latex',
          '\\begin{nbfigure}' .. anchor .. '\n' .. cb.text .. '\n\\nbfigcaption{' .. number .. '}{' .. cap .. '}\n\\end{nbfigure}')
      end
      local hash = pandoc.sha1(cb.text)
      table.insert(tikz_jobs, { hash = hash, code = cb.text, id = id, number = number })
      local cap_html = inlines_to('html', caption)
      -- Use the figure number for alt text when the caption contains math. Screen readers can
      -- read the rendered math from figcaption without spelling out the raw TeX.
      local has_math = false
      caption:walk { Math = function() has_math = true end }
      local alt = has_math and ('Рис. ' .. number) or stringify(caption)
      return pandoc.RawBlock('html', string.format(
        '<figure class="nb-figure"%s data-number="%s"><img src="fig/%s.svg" alt="%s"><figcaption><span class="nb-fig-num">Рис.&nbsp;%s.</span> %s</figcaption></figure>',
        id ~= '' and (' id="' .. id .. '"') or '', number, hash, alt:gsub('"', '&quot;'), number, cap_html))
    end,
    Inlines = function(inlines)
      local out = pandoc.Inlines {}
      local i = 1
      local changed = fix_dashes(inlines)
      while i <= #inlines do
        local id, j = eq_label_at(inlines, i)
        if id then
          local number = next_number(c)
          local m = inlines[i]
          local math = pandoc.Math('DisplayMath', m.text .. ' \\tag{' .. number .. '}')
          if FORMAT_LATEX then
            out:insert(pandoc.RawInline('latex', '\\phantomsection\\label{' .. id .. '}'))
            out:insert(math)
          else
            out:insert(pandoc.Span({ math }, { id = id, class = 'nb-eq', ['data-number'] = number }))
          end
          i = j + 1
          changed = true
        else
          out:insert(inlines[i])
          i = i + 1
        end
      end
      if changed then return out end
    end,
    Cite = resolve_cite,
    DefinitionList = function(dl)
      if not FORMAT_LATEX then return nil end
      -- A closing bracket from the term would end the optional argument to \item.
      for _, item in ipairs(dl.content) do
        local term = pandoc.Inlines { pandoc.RawInline('latex', '{') }
        term:extend(item[1])
        term:insert(pandoc.RawInline('latex', '}'))
        item[1] = term
      end
      return dl
    end,
    Table = function(tbl)
      if not FORMAT_LATEX then return nil end
      -- Pandoc rounds column widths up. Their sum can exceed 1 and produce an overfull box.
      local total = 0
      for _, cs in ipairs(tbl.colspecs) do
        if type(cs[2]) == 'number' then total = total + cs[2] end
      end
      if total > 0.97 then
        for i, cs in ipairs(tbl.colspecs) do
          if type(cs[2]) == 'number' then tbl.colspecs[i] = { cs[1], cs[2] * 0.97 / total } end
        end
        return tbl
      end
    end,
    Header = function(h)
      -- Pandoc already emits LaTeX labels and destinations for section IDs.
      if FORMAT_HTML and h.level <= 3 then
        local level = S.kind == 'legal' and math.max(1, h.level - 1) or h.level
        table.insert(S.toc, { level = level, id = h.identifier, text = text_with_math(h.content) })
      end
    end,
  }
  S.figures = tikz_jobs
  return doc
end

-- ---------------------------------------------------------------------------
-- Template metadata
-- ---------------------------------------------------------------------------

local function prep_goal(id, quiz_number)
  if id:match('^quiz_') then
    return 'Подготовка к квизу' .. ((quiz_number and quiz_number ~= '') and (' ' .. quiz_number) or '')
  end
  local n = id:match('%d+') or ''
  if id:match('^colloq') then return 'Подготовка к коллоквиуму ' .. n end
  if id:match('^exam') then return 'Подготовка к экзамену ' .. n end
  return 'Подготовка к КР-' .. n
end

local function set_template_meta(doc, config)
  local meta = doc.meta
  local course_cfg = (config.courses or {})[S.course or ''] or {}
  -- Extra notes have no entry in courses.json and name their course in the front matter.
  local course_name = course_cfg.name or meta_str(meta, 'course_name') or (S.course or '')
  meta['course_name'] = pandoc.MetaString(course_name)
  meta['program'] = pandoc.MetaString(config.program or '')
  local date = meta_str(meta, 'date')
  meta['date_ru'] = pandoc.MetaString(date_ru(date))
  if S.kind == 'theory' then
    meta['header_line'] = pandoc.MetaString((config.program or '') .. ' · ' .. course_name .. ' · Теория')
  elseif S.kind == 'program' then
    meta['header_line'] = pandoc.MetaString((config.program or '') .. ' · ' .. course_name .. ' · План учебной дисциплины')
    meta['is_program'] = true
  elseif S.kind == 'legal' then
    meta['course_name'] = pandoc.MetaString('Документы ВШЭ')
    local label = meta_str(meta, 'short_title') or meta_str(meta, 'title') or ''
    meta['header_line'] = pandoc.MetaString('Документы ВШЭ · ' .. label)
  elseif S.kind == 'prep' then
    -- Use a compact date range so it fits on one line in the footer.
    local when = date_ru(date)
    local last_day = meta_str(meta, 'active_until')
    local windowed = meta_str(meta, 'date_is_window') == 'true'
      or (S.week_id or ''):match('^colloq')
      or (S.week_id or ''):match('^exam')
      or (S.week_id or ''):match('^quiz_')
    if windowed and last_day and date and last_day ~= date then
      local y1, m1, d1 = date:match('^(%d+)-(%d+)-(%d+)$')
      local y2, m2, d2 = last_day:match('^(%d+)-(%d+)-(%d+)$')
      if y1 and y2 then
        local first = tonumber(d1) .. '.' .. m1
        if y1 ~= y2 then first = first .. '.' .. y1 end
        when = first .. '–' .. tonumber(d2) .. '.' .. m2 .. '.' .. y2
      end
    end
    local line = string.format('%s · %s · %s', config.program or '', course_name, prep_goal(S.week_id or '', meta_str(meta, 'quiz_number')))
    if when ~= '' then line = line .. ' · ' .. when end
    meta['header_line'] = pandoc.MetaString(line)
  else
    local line = string.format('%s · %s · Лекция %s · %s',
      config.program or '', course_name, tostring(S.lecture), date_ru(date))
    local synced = {}
    if pandoc.utils.type(meta['synced']) == 'List' then
      for _, v in ipairs(meta['synced']) do synced[pandoc.utils.stringify(v)] = true end
    end
    meta['header_line'] = pandoc.MetaString(line)
    -- Under the title, not in the running header (owner, 30.11.2026): «Обновлено 30.11.2026 · сверено с лекцией».
    local parts = {}
    local y, m, d = (meta_str(meta, 'updated') or ''):match('^(%d+)-(%d+)-(%d+)$')
    if y then parts[#parts + 1] = string.format('Обновлено %s.%s.%s', d, m, y) end
    local sync
    if synced.lecture and synced.seminars then sync = 'сверено с лекцией и семинарами'
    elseif synced.lecture then sync = 'сверено с лекцией' end
    if sync then
      parts[#parts + 1] = #parts == 0 and (sync:gsub('^с', 'С', 1)) or sync
    end
    if #parts > 0 then meta['status_line'] = pandoc.MetaString(table.concat(parts, ' · ')) end
  end
  -- The custom template formats the date and title.
  meta['notes_title'] = meta['title']
  return doc
end

-- Keep the syllabus grade formula with its weights table in the PDF using \needspace.
local function is_formula(b)
  return b ~= nil and b.t == 'Para' and #b.content == 1 and b.content[1].t == 'Math'
    and b.content[1].mathtype == 'DisplayMath'
end

local function keep_formula_with_table(blocks)
  local out = pandoc.Blocks {}
  for i, b in ipairs(blocks) do
    local starts = (is_formula(b) and blocks[i + 1] and blocks[i + 1].t == 'Table'
        and not (blocks[i - 1] and blocks[i - 1].t == 'Header'))
      or (b.t == 'Header' and is_formula(blocks[i + 1]) and blocks[i + 2] and blocks[i + 2].t == 'Table')
    if starts then
      local at = #out + 1
      if out[#out] and out[#out].t == 'Header' then at = #out end
      out:insert(at, pandoc.RawBlock('latex', '\\Needspace*{20\\baselineskip}'))
    end
    out:insert(b)
  end
  return out
end

function Pandoc(doc)
  local meta = doc.meta
  S.mode = meta_str(meta, 'notes_mode') or 'render'
  S.kind = meta_str(meta, 'kind') or 'notes'
  S.course = meta_str(meta, 'course')
  S.lecture = meta_str(meta, 'lecture')
  S.week_id = meta_str(meta, 'week_id')
  S.site_url = meta_str(meta, 'site_url')
  local out_path = meta_str(meta, 'notes_out')
  local config = read_json(meta_str(meta, 'notes_config') or 'pipeline/templates/courses.json') or {}

  if S.kind == 'theory' or S.kind == 'program' or S.kind == 'legal' then
    -- Theory references lecture labels; syllabi and legal docs have no local labels to collect.
    S.lecture = '0'
  else
    -- Prep documents collect local labels without a lecture number or a course index entry.
    if S.kind == 'prep' then S.lecture = '0' end
    collect(doc)
  end

  if S.mode == 'index' then
    local labels = {}
    for _, id in ipairs(S.label_order) do
      local e = S.labels[id]
      labels[id] = {
        id = id, type = e.type, name = e.name, number = e.number, title = e.title,
        tag = e.tag ~= '' and e.tag or nil,
      }
    end
    if out_path then
      write_json(out_path, {
        course = S.course, lecture = tonumber(S.lecture), week_id = S.week_id,
        kind = S.kind,
        title = meta_str(meta, 'title'), date = meta_str(meta, 'date'),
        labels = labels, label_order = S.label_order,
      })
    end
    if #errors > 0 then error('notes.lua: ' .. #errors .. ' errors') end
    return doc
  end

  -- render
  local index_path = meta_str(meta, 'notes_index')
  local idx = index_path and read_json(index_path) or {}
  S.index = idx.labels or {}
  S.lectures_index = idx.lectures or {}

  doc = render(doc)
  if FORMAT_HTML then doc = doc:walk { Inlines = glue_punctuation } end
  doc = set_template_meta(doc, config)
  if FORMAT_LATEX and S.kind == 'program' then doc.blocks = keep_formula_with_table(doc.blocks) end

  if FORMAT_HTML and out_path then
    local labels = {}
    for _, id in ipairs(S.label_order) do
      local e = S.labels[id]
      table.insert(labels, { id = id, type = e.type, name = e.name, number = e.number, title = e.title })
    end
    write_json(out_path, {
      course = S.course, course_name = meta_str(doc.meta, 'course_name'),
      kind = S.kind, lecture = tonumber(S.lecture), week_id = S.week_id,
      title = meta_str(meta, 'title'), date = meta_str(meta, 'date'),
      active_until = meta_str(meta, 'active_until'),
      date_is_window = meta_str(meta, 'date_is_window') == 'true' or nil,
      highlight_from = meta_str(meta, 'highlight_from'),
      quiz_topic = meta_str(meta, 'quiz_topic'),
      quiz_number = tonumber(meta_str(meta, 'quiz_number')),
      date_ru = meta_str(doc.meta, 'date_ru'),
      header_line = meta_str(doc.meta, 'header_line'),
      toc = S.toc, labels = labels, figures = S.figures,
    })
  end

  if #errors > 0 then
    error('notes.lua: ' .. #errors .. ' errors, see above')
  end
  return doc
end

return { { Pandoc = Pandoc } }
