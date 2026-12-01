import { useQuery } from '@tanstack/react-query';
import { get } from './api';
import type { Category, Summary } from './types';

export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: () => get<Category[]>('/categories'), staleTime: 30_000 });
export const useSummary = () => useQuery({ queryKey: ['summary'], queryFn: () => get<Summary>('/summary') });
