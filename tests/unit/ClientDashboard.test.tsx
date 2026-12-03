// Copyright (c) Meta Platforms, Inc. and affiliates.
//
// This source code is licensed under the MIT license found in the
// LICENSE file in the root directory of this source tree.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';

import ClientDashboard from '@/app/components/ClientDashboard';
import type FBL4BLauncher from '@/app/components/Fbl4bLauncher';
import { feGraphApiPostWrapper } from '@/app/feUtils';
import publicConfig from '@/app/publicConfig';
import type { SessionInfo } from '@/app/types/api';

const launcher = vi.hoisted(() => ({ props: null as ComponentProps<typeof FBL4BLauncher> | null }));
const navigation = vi.hoisted(() => ({ query: '' }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(navigation.query),
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock('@/app/components/Fbl4bLauncher', () => ({
  default: (props: ComponentProps<typeof FBL4BLauncher>): null => {
    launcher.props = props;
    return null;
  },
}));

vi.mock('@/app/feUtils', () => ({ feGraphApiPostWrapper: vi.fn() }));

function renderDashboard() {
  return render(
    <ClientDashboard
      appId="sample-app"
      appName="Sample app"
      userId="test-user"
      tpConfigs={[{ id: 'sample-config', name: 'Sample config' }]}
      publicEsVersions={publicConfig.publicEsVersions}
      publicEsDefaultVersion={publicConfig.publicEsDefaultVersion}
      publicEsFeatureTypes={publicConfig.publicEsFeatureTypes}
      publicEsFeatureOptions={publicConfig.publicEsFeatureOptions}
    />,
  );
}

function openVersionGuide(container: HTMLElement) {
  const versionLabel = Array.from(container.querySelectorAll('label')).find((label) =>
    label.textContent?.startsWith('Version'),
  );
  const help = versionLabel?.querySelector('span');
  expect(help).toBeTruthy();
  fireEvent.mouseEnter(help!);
}

describe('ClientDashboard Embedded Signup guidance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    launcher.props = null;
    navigation.query = '';
    vi.mocked(feGraphApiPostWrapper).mockResolvedValue([]);
  });

  afterEach(cleanup);

  it('recommends v5, not a public preview, for production', () => {
    const { container } = renderDashboard();
    openVersionGuide(container);

    expect(screen.getByText('v5 (Recommended for production)')).toBeInTheDocument();
    expect(screen.queryByText('v4 (Recommended for production)')).not.toBeInTheDocument();
    expect(screen.getByText(/Stable experimental UI/)).toHaveTextContent('May change at any time');
    expect(screen.getByText(/Stable experimental UI/)).toHaveTextContent('use v5 for predictable production behavior');
  });

  it('documents the additional v5 session fields', () => {
    const { container } = renderDashboard();
    openVersionGuide(container);

    const description = screen.getByText(/Session info: messaging_account_ids/);
    expect(description).toHaveTextContent('primary_waac_ids (currently [])');
    expect(description).toHaveTextContent('is_on_biz_app (Coexistence)');
  });

  it.each([
    {
      version: '',
      featureType: '',
      features: [{ name: 'app_only_install' }, { name: 'whatsapp_business_app_onboarding', enabled: false }],
    },
    {
      version: 'v5',
      featureType: '',
      features: [{ name: 'app_only_install' }, { name: 'whatsapp_business_app_onboarding', enabled: false }],
    },
    {
      version: 'v5-public-preview',
      featureType: '',
      features: [{ name: 'app_only_install' }, { name: 'whatsapp_business_app_onboarding', enabled: false }],
    },
    { version: 'v4', featureType: 'whatsapp_business_app_onboarding', features: [{ name: 'app_only_install' }] },
    {
      version: 'v3',
      featureType: 'whatsapp_business_app_onboarding',
      features: [{ name: 'app_only_install' }, { name: 'marketing_messages_lite' }],
    },
    { version: 'v3-alpha-1', featureType: '', features: [] },
  ])('filters URL-loaded options for version "$version"', ({ version, featureType, features }) => {
    const params = new URLSearchParams({
      esFeatureType: 'whatsapp_business_app_onboarding',
      esFeatures: 'app_only_install,marketing_messages_lite,whatsapp_business_app_onboarding:disabled,unknown',
    });
    if (version) params.set('esVersion', version);
    navigation.query = params.toString();
    renderDashboard();

    const payload = JSON.parse(launcher.props!.esConfig);
    expect(payload.extras.version).toBe(version || 'v5');
    expect(payload.extras.featureType).toBe(featureType || undefined);
    expect(payload.extras.features).toEqual(features);
    expect(screen.getAllByRole('combobox')[2]).toHaveValue(featureType);
  });

  it.each([true, false])('keeps WAAC IDs and is_on_biz_app=%s in the response event', async (isOnBizApp) => {
    const { container } = renderDashboard();
    const sessionInfo: SessionInfo = {
      type: 'WA_EMBEDDED_SIGNUP',
      event: 'FINISH',
      data: {
        messaging_account_ids: ['sample-waba'],
        primary_waac_ids: [],
        is_on_biz_app: isOnBizApp,
        business_id: 'sample-business',
        page_ids: [],
        catalog_ids: [],
        dataset_ids: [],
        instagram_account_ids: [],
      },
    };

    await act(async () => {
      launcher.props!.onLastEventDataChange?.(sessionInfo);
      await launcher.props!.onSaveToken?.('sample-code', sessionInfo);
    });

    const response = Array.from(container.querySelectorAll('pre')).find((pre) =>
      pre.textContent?.includes('WA_EMBEDDED_SIGNUP'),
    );
    expect(JSON.parse(response!.textContent!)).toEqual(sessionInfo);
    expect(feGraphApiPostWrapper).toHaveBeenCalledWith('/api/token', expect.objectContaining({
      waba_id: 'sample-waba',
      waba_ids: ['sample-waba'],
    }));
  });
});
