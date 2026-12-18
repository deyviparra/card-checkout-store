import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { cartReducer } from '../features/cart/cartSlice';
import { catalogReducer } from '../features/catalog/catalogSlice';
import { checkoutReducer } from '../features/checkout/checkoutSlice';
import { loadPersistedState, subscribeToPersistence } from './persistence';

const rootReducer = combineReducers({
  catalog: catalogReducer,
  cart: cartReducer,
  checkout: checkoutReducer,
});

export type RootState = ReturnType<typeof rootReducer>;

/** Creates a store instance; tests call this with preloadedState for isolation. */
export function setupStore(preloadedState?: Partial<RootState>) {
  return configureStore({
    reducer: rootReducer,
    preloadedState,
  });
}

export const store = setupStore(loadPersistedState());
subscribeToPersistence(store);

export type AppStore = ReturnType<typeof setupStore>;
export type AppDispatch = AppStore['dispatch'];
