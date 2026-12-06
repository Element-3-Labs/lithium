import { languageName, PREFERRED_LANGUAGES } from '@lithium/core'
import type { ReactNode } from 'react'
import { toggleLanguage } from '@/lib/languageChoice'

/** Checkboxes for audio languages (ISO 639-2 codes), in the order of `codes`. */
export default function LanguageChecks({ legend, codes = PREFERRED_LANGUAGES, value, onChange }: { legend: ReactNode; codes?: string[]; value: string[]; onChange: (languages: string[]) => void }) {
  // Codes already chosen but not offered stay visible, so they can be unchecked.
  const shown = [...codes, ...value.filter((c) => !codes.includes(c))]
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        {shown.map((code) => (
          <label key={code} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
            <input
              type="checkbox"
              value={code}
              checked={value.includes(code)}
              onChange={(e) => onChange(toggleLanguage(codes, value, code, e.target.checked))}
              className="size-4 accent-[var(--primary)]"
            />
            {languageName(code) ?? code}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
