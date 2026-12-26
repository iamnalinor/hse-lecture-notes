import type { ReactNode } from "react";

import { HOME_INTRO } from "#web/shared/ui/page-layout.ts";

import { RotatingSlogan } from "./rotating-slogan.tsx";

export const HomeIntroduction = ({ example }: { readonly example?: ReactNode }) => (
  <section className={HOME_INTRO}>
    <div className="lg:@min-[1008px]/reader:self-start" data-home-introduction-copy="">
      <RotatingSlogan />
      <p className="mb-0 max-w-140 text-body/relaxed text-ink/85 sm:text-title3/relaxed">
        Мультитул для учебы на первом курсе ПИ: конспекты, ПУДы, генераторы вариантов и многое
        другое
      </p>
    </div>
    {example}
  </section>
);
