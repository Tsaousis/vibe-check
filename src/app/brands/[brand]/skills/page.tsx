import { getBrandService } from "@/brand-service";
import { SkillLibrary } from "@/components/skill-library";

export const dynamic = "force-dynamic";

export default async function SkillsPage({ params }: { params: Promise<{ brand: string }> }) {
  const { brand } = await params;
  const skills = await getBrandService().listSkills(brand);
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-12 lg:px-10">
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
        {brand} · Skills
      </div>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950">Workflow Skill library</h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-neutral-600">
        The company authors or imports Skills. Vibe Check stores every Version and distributes the matching workflow to connected agents. Generated Brand Skills remain optional.
      </p>
      <div className="mt-8">
        <SkillLibrary brand={brand} initialSkills={skills} />
      </div>
    </main>
  );
}
