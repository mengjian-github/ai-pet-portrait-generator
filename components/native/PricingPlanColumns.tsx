"use client";

import { useState } from "react";
import PricingCheckoutLink from "./PricingCheckoutLink";

export type PricingOption = {
  id: string;
  name: string;
  tagline: string;
  generations: string;
  price: string;
  rowPrice: string;
  regularPrice?: string;
  priceSuffix: string;
  unitPrice: string;
  terms?: string;
  action: string;
  features: string[];
};

function PlanOptions({ group, legend, options, selectedId, onSelect }: {
  group: string;
  legend: string;
  options: PricingOption[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <fieldset className="plan-options">
      <legend>{legend}</legend>
      <div className="plan-option-list">
        {options.map((option) => (
          <label className="plan-option" data-shipsite-plan-option data-product={option.id} data-selected={selectedId === option.id ? "true" : "false"} key={option.id}>
            <input className="plan-option-input" type="radio" name={group} value={option.id} checked={selectedId === option.id} onChange={() => onSelect(option.id)} />
            <span className="plan-option-copy">
              <span className="plan-option-generations">{option.generations}</span>
              <strong className="plan-option-price">{option.rowPrice}</strong>
              <span className="plan-option-unit">{option.unitPrice}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function PlanPrice({ option }: { option: PricingOption }) {
  return (
    <p className="ss-plan-price" aria-live="polite">
      <strong>{option.price}</strong>
      {option.regularPrice ? <> <s>{option.regularPrice}</s></> : null}
      {option.priceSuffix ? <span>{option.priceSuffix}</span> : null}
    </p>
  );
}

export default function PricingPlanColumns({ free, studio, packs }: { free: PricingOption; studio: PricingOption[]; packs: PricingOption[] }) {
  const [freeId, setFreeId] = useState(free.id);
  const [studioId, setStudioId] = useState(studio[0].id);
  const [packId, setPackId] = useState(packs[0].id);
  const selectedStudio = studio.find((option) => option.id === studioId) ?? studio[0];
  const selectedPack = packs.find((option) => option.id === packId) ?? packs[0];

  return (
    <div className="ss-plan-list">
      <article className="ss-plan-card">
        <header className="ss-plan-head"><h2>Free Local Editor</h2><p className="ss-plan-tagline">{free.tagline}</p></header>
        <PlanOptions group="free-plan" legend="Free plan size" options={[free]} selectedId={freeId} onSelect={setFreeId} />
        <PlanPrice option={free} />
        <ul className="ss-plan-features">{free.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
        <a className="ss-button ss-secondary" data-shipsite-cta data-shipsite-offer="free" data-product="free" href="/#editor">{free.action}</a>
      </article>

      <article className="ss-plan-card" data-featured="true">
        <header className="ss-plan-head"><h2>Studio <span className="ss-plan-badge">Most popular</span></h2><p className="ss-plan-tagline">{selectedStudio.tagline}</p></header>
        <PlanOptions group="studio-plan" legend="Studio billing period" options={studio} selectedId={studioId} onSelect={setStudioId} />
        <PlanPrice option={selectedStudio} />
        {selectedStudio.terms ? <p className="ss-plan-note">{selectedStudio.terms}</p> : null}
        <ul className="ss-plan-features">{selectedStudio.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
        <PricingCheckoutLink plan={selectedStudio.id} className="ss-button ss-primary">{selectedStudio.action}</PricingCheckoutLink>
      </article>

      <article className="ss-plan-card">
        <header className="ss-plan-head"><h2>Cloud AI Credits</h2><p className="ss-plan-tagline">{selectedPack.tagline}</p></header>
        <PlanOptions group="cloud-credit-pack" legend="Cloud AI credit pack size" options={packs} selectedId={packId} onSelect={setPackId} />
        <PlanPrice option={selectedPack} />
        <p className="ss-plan-note">Cloud AI portrait credits never expire. Every pack includes 4K PNG export up to 3600x4500 and commercial use.</p>
        <ul className="ss-plan-features">{selectedPack.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
        <PricingCheckoutLink plan={selectedPack.id} className="ss-button ss-primary">{selectedPack.action}</PricingCheckoutLink>
      </article>
    </div>
  );
}
