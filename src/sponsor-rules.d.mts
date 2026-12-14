export function publicHttps(value:unknown):string|null;
export function positiveId(value:unknown):string|null;
export function parsePartner(value:unknown):{name:string;website:string}|null;
export function parseSponsor(value:unknown):{partner:string;chain:string;title:string;description:string;destination:string;start:string;end:string;maxViews:number}|null;
export function parseMoney(value:unknown):{campaign:string;currency:string;minor:string;reference:string;original:string|null}|null;
export function currencyAmount(minor:string|number|bigint,currency:string):string;
export function interestRate(views:number,interest:number):string;
