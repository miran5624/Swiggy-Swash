import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

const CART_STORAGE_KEY = 'batch-drop:cart:v1';

interface CartState {
  windowId: string | null;
  /** Map of menu_item_id -> positive integer quantity. Prices are NEVER stored as authoritative. */
  items: Record<string, number>;
}

interface CartContextValue {
  windowId: string | null;
  items: Record<string, number>;
  totalItemCount: number;
  setWindowId: (windowId: string) => void;
  setQuantity: (windowId: string, menuItemId: string, quantity: number) => void;
  clearCart: () => void;
  getPayloadItems: () => Array<{ menu_item_id: string; quantity: number }>;
}

const CartContext = createContext<CartContextValue | null>(null);

function loadCart(): CartState {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return { windowId: null, items: {} };
    const parsed = JSON.parse(raw) as Partial<CartState>;
    const cleanItems: Record<string, number> = {};
    if (parsed.items && typeof parsed.items === 'object') {
      for (const [key, val] of Object.entries(parsed.items)) {
        if (typeof val === 'number' && Number.isInteger(val) && val > 0) {
          cleanItems[key] = val;
        }
      }
    }
    return {
      windowId: typeof parsed.windowId === 'string' ? parsed.windowId : null,
      items: cleanItems,
    };
  } catch {
    return { windowId: null, items: {} };
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CartState>(() => loadCart());

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota / privacy mode errors.
    }
  }, [state]);

  const setWindowId = useCallback((nextWindowId: string) => {
    setState((prev) => {
      if (prev.windowId === nextWindowId) return prev;
      return { windowId: nextWindowId, items: {} };
    });
  }, []);

  const setQuantity = useCallback((targetWindowId: string, menuItemId: string, quantity: number) => {
    setState((prev) => {
      const baseItems = prev.windowId === targetWindowId ? { ...prev.items } : {};
      const safeQty = Math.max(0, Math.trunc(quantity));
      if (safeQty === 0) {
        delete baseItems[menuItemId];
      } else {
        baseItems[menuItemId] = Math.min(safeQty, 20);
      }
      return { windowId: targetWindowId, items: baseItems };
    });
  }, []);

  const clearCart = useCallback(() => {
    setState((prev) => ({ windowId: prev.windowId, items: {} }));
  }, []);

  const totalItemCount = useMemo(
    () => Object.values(state.items).reduce((sum, q) => sum + q, 0),
    [state.items],
  );

  const getPayloadItems = useCallback(
    () =>
      Object.entries(state.items)
        .filter(([, q]) => q > 0)
        .map(([menu_item_id, quantity]) => ({ menu_item_id, quantity })),
    [state.items],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      windowId: state.windowId,
      items: state.items,
      totalItemCount,
      setWindowId,
      setQuantity,
      clearCart,
      getPayloadItems,
    }),
    [clearCart, getPayloadItems, setQuantity, setWindowId, state.items, state.windowId, totalItemCount],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used inside CartProvider');
  }
  return ctx;
}
