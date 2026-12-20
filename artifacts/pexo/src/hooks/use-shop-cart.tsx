import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { safeStorage as localStorage } from "@/lib/safe-storage";

export interface CartItem {
  id: string;
  variantId: string;
  title: string;
  price: number;
  currency: string;
  quantity: number;
  image?: string;
  availableForSale?: boolean;
  aliexpressProductId?: string;
  aliexpressSkuAttr?: string;
}

interface CartContextType {
  cartId: string | null;
  checkoutUrl: string | null;
  items: CartItem[];
  isLoading: boolean;
  marketError: string | null;
  addToCart: (variantId: string, itemData: Omit<CartItem, "id" | "quantity">, qty?: number) => Promise<void>;
  updateQuantity: (lineId: string, quantity: number) => Promise<void>;
  removeItem: (lineId: string) => Promise<void>;
  refreshCart: () => Promise<void>;
  clearCart: () => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

const CART_ITEMS_KEY = "pexly_aliexpress_cart_items_v1";
const CART_UPDATED_EVENT = "pexly-shop-cart-updated";

function readStoredItems(): CartItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CART_ITEMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredItems(items: CartItem[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CART_ITEMS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(readStoredItems);
  const [isLoading, setIsLoading] = useState(false);

  const itemsRef = React.useRef<CartItem[]>(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const persist = useCallback((next: CartItem[], action: string) => {
    itemsRef.current = next;
    setItems(next);
    writeStoredItems(next);
    window.dispatchEvent(new CustomEvent(CART_UPDATED_EVENT, { detail: { action, source: "internal" } }));
  }, []);

  const clearCart = useCallback(() => {
    if (typeof window === "undefined") return;
    localStorage.removeItem(CART_ITEMS_KEY);
    setItems([]);
    itemsRef.current = [];
    window.dispatchEvent(new CustomEvent(CART_UPDATED_EVENT, { detail: { action: "clear", source: "internal" } }));
  }, []);

  const refreshCart = useCallback(async () => {
    const stored = readStoredItems();
    if (JSON.stringify(stored) !== JSON.stringify(itemsRef.current)) {
      setItems(stored);
      itemsRef.current = stored;
    }
  }, []);

  useEffect(() => {
    const handleExternalUpdate = (e: any) => {
      if (e?.detail?.source === "internal") return;
      const fresh = readStoredItems();
      if (JSON.stringify(fresh) !== JSON.stringify(itemsRef.current)) {
        setItems(fresh);
        itemsRef.current = fresh;
      }
    };

    const storageListener = (e: StorageEvent) => {
      if (e.key === CART_ITEMS_KEY || e.key === null) {
        handleExternalUpdate(e);
      }
    };

    window.addEventListener("storage", storageListener);
    window.addEventListener("cart-updated", handleExternalUpdate);
    window.addEventListener(CART_UPDATED_EVENT, handleExternalUpdate);

    return () => {
      window.removeEventListener("storage", storageListener);
      window.removeEventListener("cart-updated", handleExternalUpdate);
      window.removeEventListener(CART_UPDATED_EVENT, handleExternalUpdate);
    };
  }, []);

  const addToCart = async (
    variantId: string,
    itemData: Omit<CartItem, "id" | "quantity">,
    qty: number = 1,
  ) => {
    setIsLoading(true);
    try {
      const safeQty = Math.max(1, Math.floor(qty));
      const current = [...itemsRef.current];
      const existingIdx = current.findIndex((item) => item.variantId === variantId);

      let next: CartItem[];
      if (existingIdx > -1) {
        next = current.map((item, idx) =>
          idx === existingIdx ? { ...item, quantity: item.quantity + safeQty } : item,
        );
      } else {
        const lineId = `ae_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        next = [
          ...current,
          {
            ...itemData,
            id: lineId,
            variantId,
            quantity: safeQty,
            availableForSale: itemData.availableForSale ?? true,
          },
        ];
      }

      persist(next, "add");
      toast.success("Added to cart!");
    } catch {
      toast.error("Failed to add to cart");
    } finally {
      setIsLoading(false);
    }
  };

  const updateQuantity = async (lineId: string, quantity: number) => {
    if (quantity <= 0) {
      await removeItem(lineId);
      return;
    }
    const next = itemsRef.current.map((item) =>
      item.id === lineId ? { ...item, quantity } : item,
    );
    persist(next, "update");
  };

  const removeItem = async (lineId: string) => {
    const next = itemsRef.current.filter((item) => item.id !== lineId);
    persist(next, "remove");
    toast.success("Item removed from cart");
  };

  return (
    <CartContext.Provider
      value={{
        cartId: items.length > 0 ? "aliexpress_local_cart" : null,
        checkoutUrl: items.length > 0 ? "/checkout" : null,
        items,
        isLoading,
        marketError: null,
        addToCart,
        updateQuantity,
        removeItem,
        refreshCart,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
};
