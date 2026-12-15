import type { ReactNode } from "react";

import { RotatingSlogan } from "./rotating-slogan.tsx";

export const HomeIntroduction = ({ example }: { readonly example?: ReactNode }) => (
  <section className="grid items-center gap-6 pt-8 pb-10 sm:pt-12 sm:pb-16 lg:@min-[1008px]/reader:grid-cols-[minmax(0,1fr)_minmax(0,520px)] lg:@min-[1008px]/reader:gap-16 lg:@min-[1008px]/reader:pt-19 lg:@min-[1008px]/reader:pb-0">
    <div className="lg:@min-[1008px]/reader:self-start" data-home-introduction-copy="">
      <RotatingSlogan />
      <p className="mb-0 max-w-140 text-body/relaxed text-ink/85 sm:text-title3/relaxed">
        Алгебра, матан, дискра и АиАЯ первого курса ПИ. На каждую лекцию есть конспект: определения
        и теоремы с номерами, доказательства, примеры и задачи с решениями.
      </p>
    </div>
    {example}
  </section>
);
