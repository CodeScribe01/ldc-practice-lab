import { lazy, Suspense } from 'react'
import type { EfficiencyState } from '../../lib/types.ts'
import { Loading } from '../../ui/primitives.tsx'
import type { SimulatorProps, WordState, WorkbookState } from './contract.ts'

// Each simulator is a large module; load only the one the paper needs.
const WordSimulator = lazy(() => import('../word/index.ts').then((m) => ({ default: m.WordSimulator })))
const ExcelSimulator = lazy(() => import('../excel/index.ts').then((m) => ({ default: m.ExcelSimulator })))

/** Chooses the Word or Excel simulator for an efficiency paper. */
export function Simulator({ application, ...props }: SimulatorProps<EfficiencyState> & { application: 'word' | 'excel' }) {
  return (
    <Suspense fallback={<Loading label={application === 'word' ? 'Opening Word…' : 'Opening Excel…'} />}>
      {application === 'word' ? (
        <WordSimulator {...(props as SimulatorProps<WordState>)} />
      ) : (
        <ExcelSimulator {...(props as SimulatorProps<WorkbookState>)} />
      )}
    </Suspense>
  )
}
