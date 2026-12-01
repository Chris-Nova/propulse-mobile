import { TokenStorage } from './storage';

// Set EXPO_PUBLIC_API_URL in .env; the fallback is the production API (the backend's allowed host)
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://api.getpropulse.app';

export interface FetchPayload {
  contentType?: string;
  removeToken?: boolean;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: Record<string, any>;
  path?: string;
  url?: string;
}

export interface FetchResponse {
  message: string;
  code?: string;
  success: boolean;
  errors?: Record<string, any> | null;
  data?: any;
}

let _signOutCallback: (() => void) | null = null;

export const registerSignOutCallback = (cb: () => void) => {
  _signOutCallback = cb;
};

// Called when the server refuses something because the plan does not cover it (e.g. sending a
// message after the trial ended). The billing screens' own requests are left out, so the prompt
// never appears on top of them.
let _subscriptionRequiredCallback: ((message?: string) => void) | null = null;

export const registerSubscriptionRequiredCallback = (cb: (message?: string) => void) => {
  _subscriptionRequiredCallback = cb;
};

export const Fetch = async (props: FetchPayload): Promise<FetchResponse> => {
  const {
    contentType = 'application/json',
    removeToken = false,
    body = undefined,
    method = 'GET',
    path,
    url,
  } = props;

  if (!url && !path) throw new Error('One of url or path must be provided');

  const endpoint = url ?? `${API_URL}${path}`;
  console.log('API ENDPOINT:', endpoint, 'API_URL:', API_URL);
  const token = !removeToken ? await TokenStorage.getToken() : null;

  let json: FetchResponse = {
    message: 'An error occurred',
    code: 'unknown_error',
    success: false,
    errors: null,
    data: null,
  };

  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'FRONTEND-APP-URL': 'https://app.getpropulse.app',
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const config: RequestInit = {
    method,
    headers,
    ...(body && !['GET', 'DELETE'].includes(method)
      ? { body: JSON.stringify(body) }
      : {}),
  };

  try {
    const response = await fetch(endpoint, config);
    const data = await response.json();

    if (!response.ok) {
      const isExpiredToken = ['token_invalid', 'token_not_valid'].includes(
        data?.code
      );
      if (isExpiredToken && _signOutCallback) {
        _signOutCallback();
      }
      if (
        data?.code === 'subscription_required' &&
        _subscriptionRequiredCallback &&
        !/^\/(subscription|payment)/.test(path ?? '')
      ) {
        _subscriptionRequiredCallback(typeof data?.message === 'string' ? data.message : undefined);
      }
    }

    json = data as FetchResponse;
  } catch (error: any) {
    json.message = error?.message ?? 'A network error occurred';
  }

  return json;
};
